"""Publica as contagens de pedestres de 2026 nas travessias de São Paulo."""

from __future__ import annotations

import argparse
import csv
import hashlib
import io
import json
import subprocess
from datetime import date
from pathlib import Path

HERE = Path(__file__).resolve().parent
OUTPUT = HERE.parents[1] / "shared/mobility/counts_sp.json"
CATALOG = "https://www.ciclocidade.org.br/noticias/monitoramento-viagens-em-bicicleta-ciclocidade/"
FOLDER = "https://drive.google.com/drive/folders/1gdh0z9vyM-faJnPR3ZvUDZA5khNFYszn"
COUNTS = "pedestres_2026.csv"
LOCATIONS = "locais_23_26_completo.geojson"
# SHA-256 publicados pela Ciclocidade em 03_documentacao/checksums_sha256.txt.
FILES = {
    COUNTS: (
        "10x3pGMgC6XlympbUSMt2692RxlC-jhdl",
        "9b86e8e0d805ccaa6a52e7cdd0a7b242d29cdf7fa5689d048c7e96f44c9d12a1",
    ),
    LOCATIONS: (
        "17ugiDKRlkCRRxkBBj-S5j_hlWJgULuiR",
        "cb6e5c1b07ea0557de23bcece2a92ccc98b3872f380bb584d98ce8bc882577bb",
    ),
}


def source(name: str, directory: Path | None) -> bytes:
    file_id, digest = FILES[name]
    if directory:
        raw = (directory / name).read_bytes()
    else:
        url = "https://drive.google.com/uc?export=download&id=" + file_id
        raw = subprocess.check_output(
            ["curl", "-fsSL", "--max-time", "60", "--retry", "2", url]
        )
    if hashlib.sha256(raw).hexdigest() != digest:
        raise ValueError(f"Verifique a edição de {name} e o manifesto da Ciclocidade.")
    return raw


def read_counts(raw: bytes) -> dict:
    reader = csv.DictReader(io.StringIO(raw.decode("utf-8-sig")))
    required = {"pedestre_total", "pedestre_sentido1", "pedestre_sentido2"}
    if not required.issubset(reader.fieldnames or ()):
        raise ValueError("Faltam as colunas de pedestres da Ciclocidade.")
    rows = list(reader)
    # O CSV termina com uma linha de totais, sem código ou data de medição.
    if not rows or rows[-1]["codigo_local"] or rows[-1]["pedestre_total"] != "8999":
        raise ValueError("Total geral divergente do relatório.")
    counts = {}
    for row in rows[:-1]:
        code = row["codigo_local"]
        day = date.fromisoformat(row["data"])
        if not code or day.year != 2026:
            raise ValueError("Local ou data inválidos.")
        site = counts.setdefault(code, {"date": day.isoformat()})
        period = {"manhã": "morning", "tarde": "evening"}.get(row["período"])
        if not period or period in site or site["date"] != day.isoformat():
            raise ValueError(f"Turnos incompatíveis em {code}.")
        total = int(row["pedestre_total"])
        directions = [float(row[f"pedestre_sentido{k}"]) for k in (1, 2)]
        if (
            any(v < 0 or not v.is_integer() for v in directions)
            or sum(directions) != total
        ):
            raise ValueError(f"Total incompatível com os sentidos em {code}.")
        site[period] = total
    if len(counts) != 17 or len(rows) != 35:
        raise ValueError("Esperados 17 pontos com dois turnos cada.")
    if (
        sum(p["morning"] for p in counts.values()),
        sum(p["evening"] for p in counts.values()),
    ) != (
        3961,
        5038,
    ):
        raise ValueError("Totais por turno divergentes do relatório.")
    return counts


def clip_axis(line: list, lat: float, lng: float) -> list:
    """Guarda apenas a vizinhança da seção medida, em metros locais."""
    from shapely import LineString, Point
    from shapely.ops import substring

    axis = LineString([((x - lng) * 102050, (y - lat) * 110750) for y, x in line])
    origin = Point(0, 0)
    if not axis.is_simple or axis.distance(origin) > 25:
        raise ValueError("Eixo não confirmado na seção de contagem.")
    center = axis.project(origin)
    section = substring(axis, max(0, center - 55), min(axis.length, center + 55))
    if section.length < 25:
        raise ValueError("Eixo curto demais para confirmar a direção.")
    return [
        [round(lat + y / 110750, 7), round(lng + x / 102050, 7)]
        for x, y in section.coords
    ]


def build(counts: dict, locations: dict) -> dict:
    if locations["crs"]["properties"]["name"] != "urn:ogc:def:crs:OGC:1.3:CRS84":
        raise ValueError("Esperada a ordem longitude e latitude do CRS84.")
    axes = json.loads((HERE / "bridges.json").read_text(encoding="utf-8"))
    sites = {}
    for feature in locations["features"]:
        properties = feature["properties"]
        code = properties["cd_local"]
        if code not in counts:
            continue
        geometry = feature["geometry"]
        if code in sites or geometry["type"] != "Point":
            raise ValueError(f"Local duplicado ou sem ponto em {code}.")
        lng, lat = geometry["coordinates"]
        if not (-24.1 < lat < -23.2 and -47 < lng < -46.2):
            raise ValueError(f"Coordenadas fora da região em {code}.")
        sites[code] = {
            "code": code,
            "name": properties["nm_local"].replace("Viadulto", "Viaduto"),
            "lat": lat,
            "lng": lng,
            **counts[code],
            "axes": [clip_axis(line, lat, lng) for line in axes.get(code, {}).values()],
        }
    if sites.keys() != counts.keys() or not axes.keys() <= sites.keys():
        raise ValueError("Faltam coordenadas de uma ou mais travessias.")
    return {
        "meta": {
            "source": "Ciclocidade",
            "kind": "pedestrian_crossings",
            "year": 2026,
            "url": CATALOG,
            "data": FOLDER,
            "unit": "Passagens de pedestres por turno de três horas",
            "morningStart": 420,
            "eveningStart": 1020,
            "durationMinutes": 180,
            "geometry": "© OpenStreetMap contributors · 25/12/2026",
            "license": "ODbL 1.0",
            "licenseUrl": "https://opendatacommons.org/licenses/odbl/1-0/",
        },
        "sites": [sites[code] for code in sorted(sites)],
    }


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--source-dir", type=Path, help="Pasta local com os dois arquivos originais."
    )
    directory = parser.parse_args().source_dir
    payload = build(
        read_counts(source(COUNTS, directory)), json.loads(source(LOCATIONS, directory))
    )
    OUTPUT.write_text(
        json.dumps(payload, ensure_ascii=False, separators=(",", ":")) + "\n",
        encoding="utf-8",
    )
    print(f"{OUTPUT.name} · {len(payload['sites'])} pontos da Ciclocidade")


if __name__ == "__main__":
    main()
