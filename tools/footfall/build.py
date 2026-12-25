"""Indicadores históricos de pedestres. Execute na raiz do repositório."""

from __future__ import annotations

import argparse
import csv
import hashlib
import io
import json
import re
import subprocess
from collections import defaultdict
from datetime import date
from pathlib import Path
from urllib.parse import urlencode

HERE = Path(__file__).resolve().parent
SITES = HERE / "sites.csv"
OUTPUT = HERE.parents[1] / "shared/mobility/footfall.json"
REPORT = (
    "https://www.cetsp.com.br/media/1113490/relatorio-msvp-2019-revisao-2-junho-22.pdf"
)
SHA256 = "98926d0b774d70e7f41b59fe340fb7b9a430354cdd02a4a9b169efc37a7b1b61"
WFS = "https://wfs.geosampa.prefeitura.sp.gov.br/geoserver/geoportal/wfs"
LAYER = "geoportal:segmento_logradouro"
CATALOG = (
    "https://www.cetsp.com.br/consultas/relatorios-corporativos-%28estatisticas%29.aspx"
)
# Três intervalos horários por lado da rua. O ponto separa milhares no relatório.
INTERVAL = r" (\d\d:\d\d)-(\d\d:\d\d) (\d{1,3}(?:\.\d{3})?)(?![\d.])"
ROW = re.compile(r"(\d\d/\d\d/2019) (Par|Ímpar)" + INTERVAL * 3)


def download(url: str) -> bytes:
    return subprocess.check_output(
        ["curl", "-fsSL", "--max-time", "120", "--retry", "2", url]
    )


def extract_page(text: str, period: str) -> list[dict]:
    rows = ROW.findall(" ".join(text.split()))
    if len(rows) != 6:
        raise ValueError(
            "A página precisa conter três trechos, cada um com duas calçadas."
        )
    result = []
    for left, right in zip(rows[::2], rows[1::2]):
        if {left[1], right[1]} != {"Par", "Ímpar"} or left[0] != right[0]:
            raise ValueError("Lados da via ou datas incompatíveis.")
        starts = left[2::3]
        ends = left[3::3]
        possible = ["07:00"] if period == "morning" else ["16:30", "17:00"]
        if (
            starts != right[2::3]
            or ends != right[3::3]
            or starts[0] not in possible
            or starts[1:] != ends[:-1]
            or any(f"{int(a[:2]) + 1:02d}{a[2:]}" != b for a, b in zip(starts, ends))
        ):
            raise ValueError("Horários inconsistentes ou inesperados.")
        hourly = [
            int(a.replace(".", "")) + int(b.replace(".", ""))
            for a, b in zip(left[4::3], right[4::3])
        ]
        day, month, year = map(int, left[0].split("/"))
        result.append(
            {
                period + "Date": date(year, month, day).isoformat(),
                period + "Start": starts[0],
                period + "End": ends[-1],
                period: sum(hourly),
                "hourly": hourly,
            }
        )
    return result


def read_sites() -> list[dict]:
    with SITES.open(encoding="utf-8", newline="") as stream:
        sites = sorted(csv.DictReader(stream), key=lambda s: int(s["site"]))
    if [s["site"] for s in sites] != [str(i) for i in range(1, 25)]:
        raise ValueError("O índice dos trechos da CET deve ir de 1 a 24, sem lacunas.")
    return sites


def clip_axes(road, start, end):
    """Recorta apenas eixos contínuos com os dois cruzamentos reais, em UTM."""
    from shapely import get_parts, line_merge
    from shapely.ops import substring

    def cuts(line, cross_road):
        return [
            line.project(point)
            for point in get_parts(line.intersection(cross_road))
            if point.geom_type == "Point" and not point.is_empty
        ]

    if start.equals(end):
        return []
    axes = []
    # line_merge une extremidades coincidentes, sem criar conexões entre pistas.
    for line in get_parts(line_merge(road)):
        first, last = cuts(line, start), cuts(line, end)
        if not first or not last:
            continue
        # Em cruzamentos com vias duplicadas, exclui o interior das interseções.
        length, a, b = min((abs(u - v), u, v) for u in first for v in last)
        # Evita pequenos conectores dentro de um único entroncamento e desvios.
        if 30 <= length <= 350 and length <= 1.4 * line.interpolate(a).distance(
            line.interpolate(b)
        ):
            axes.append(substring(line, a, b))
    return axes


def geocode(sites: list[dict]) -> None:
    """Localiza os marcadores e recorta eixos no cadastro de vias da cidade."""
    from pyproj import Transformer
    from shapely import MultiLineString, Point, remove_repeated_points
    from shapely.geometry import shape
    from shapely.ops import nearest_points

    codes = {s[k] for s in sites for k in ("road", "start", "end")}
    if not all(re.fullmatch(r"\d{6}", code) for code in codes):
        raise ValueError("CODLOG inválido.")
    query = urlencode(
        {
            "service": "WFS",
            "version": "2.0.0",
            "request": "GetFeature",
            "typeNames": LAYER,
            "propertyName": "ge_linha,codlog",
            "outputFormat": "application/json",
            "srsName": "EPSG:31983",
            "CQL_FILTER": "codlog IN (" + ",".join(map(repr, sorted(codes))) + ")",
        }
    )
    data = json.loads(download(WFS + "?" + query))
    if len(data["features"]) != int(data["numberMatched"]):
        raise ValueError("Resposta incompleta do GeoSampa.")
    parts = defaultdict(list)
    for feature in data["features"]:
        line = remove_repeated_points(shape(feature["geometry"]))
        parts[feature["properties"]["codlog"]].append(line)
    if parts.keys() != codes:
        raise ValueError("O GeoSampa não retornou todos os logradouros.")
    roads = {k: MultiLineString(v) for k, v in parts.items()}
    to_wgs84 = Transformer.from_crs(31983, 4326, always_xy=True)

    def crossing(road, reference, site):
        intersections = road.intersection(reference)
        if not intersections.is_empty:
            return intersections.centroid
        # A Rua Manuel Pinto Guedes termina a ~58 m do eixo da Estrada do M’Boi Mirim.
        if site == "6" and road.distance(reference) <= 65:
            return nearest_points(road, reference)[0]
        raise ValueError(f"Referência sem cruzamento no trecho {site}.")

    for site in sites:
        road = roads[site["road"]]
        start, end = roads[site["start"]], roads[site["end"]]
        a, b = (crossing(road, ref, site["site"]) for ref in (start, end))
        center = Point((a.x + b.x) / 2, (a.y + b.y) / 2)
        if a.distance(b) > 350 or center.distance(road) > 30:
            raise ValueError(f"Rever limites do trecho {site['site']}.")
        lng, lat = to_wgs84.transform(center.x, center.y)
        lines = sorted(
            [[round(y, 6), round(x, 6)] for x, y in to_wgs84.itransform(axis.coords)]
            for axis in clip_axes(road, start, end)
        )
        site.update(
            lat=f"{lat:.6f}",
            lng=f"{lng:.6f}",
            lines=json.dumps(lines, separators=(",", ":")),
        )


def build(pdf: bytes, sites: list[dict]) -> dict:
    if hashlib.sha256(pdf).hexdigest() != SHA256:
        raise ValueError(
            "O relatório mudou. Revise as páginas e o índice de trechos da CET."
        )
    from pypdf import PdfReader

    reader = PdfReader(io.BytesIO(pdf))
    periods = {}
    for period, first in [("morning", 158), ("evening", 167)]:
        periods[period] = [
            record
            for page in range(first, first + 8)
            for record in extract_page(reader.pages[page - 1].extract_text(), period)
        ]
    points = []
    for site in sites:
        index = int(site["site"]) - 1
        am, pm = periods["morning"][index], periods["evening"][index]
        lat, lng = float(site["lat"]), float(site["lng"])
        if not (-24.1 < lat < -23.2 and -47 < lng < -46.2):
            raise ValueError(f"Trecho fora da região esperada: {site['site']}.")
        lines = json.loads(site["lines"])
        if not isinstance(lines, list) or any(
            len(line) < 2
            or any(not (abs(y - lat) < 0.003 and abs(x - lng) < 0.003) for y, x in line)
            for line in lines
        ):
            raise ValueError(f"Eixo fora do trecho {site['site']}.")
        points.append(
            {
                "lat": lat,
                "lng": lng,
                "name": site["name"],
                "segment": site["segment"],
                "lines": lines,
                **am,
                **pm,
                "hourly": am["hourly"] + pm["hourly"],
            }
        )
    if len(points) != 24 or len({(p["lat"], p["lng"]) for p in points}) != 24:
        raise ValueError("Faltam pontos distintos da contagem.")
    return {
        "meta": {
            "source": "CET-SP · MSVP 2019",
            "year": 2019,
            "url": REPORT + "#page=158",
            "catalog_url": CATALOG,
            "source_sha256": SHA256,
            "sites_with_lines": sum(bool(p["lines"]) for p in points),
            "unit": "Passagens de pedestres nas duas calçadas por período de 3 horas",
            "coordinates": "Trechos aproximados · Prefeitura de São Paulo · GeoSampa",
            "layer": LAYER,
            "geometry_url": WFS,
            "geometry_license": "CC BY-SA 4.0",
            "geometry_license_url": "https://creativecommons.org/licenses/by-sa/4.0/",
        },
        "count": len(points),
        "points": points,
    }


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--pdf", type=Path, help="Cópia local do relatório MSVP 2019.")
    parser.add_argument(
        "--refresh-sites", action="store_true", help="Recalcular locais via GeoSampa."
    )
    args = parser.parse_args()
    sites = read_sites()
    if args.refresh_sites:
        geocode(sites)
    payload = build(args.pdf.read_bytes() if args.pdf else download(REPORT), sites)
    if args.refresh_sites:
        with SITES.open("w", encoding="utf-8", newline="") as stream:
            writer = csv.DictWriter(stream, fieldnames=sites[0], lineterminator="\n")
            writer.writeheader()
            writer.writerows(sites)
    OUTPUT.parent.mkdir(parents=True, exist_ok=True)
    OUTPUT.write_text(
        json.dumps(payload, ensure_ascii=False, separators=(",", ":")) + "\n",
        encoding="utf-8",
    )
    print(f"{OUTPUT.name} · {payload['count']} trechos da CET-SP")


if __name__ == "__main__":
    main()
