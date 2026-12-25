"""Gera o índice mensal de entradas em estações da capital. Ver STATION_FLOW.md."""

from __future__ import annotations

import argparse
import csv
import hashlib
import io
import json
import re
import subprocess
from calendar import monthrange
from collections import defaultdict
from pathlib import Path
from statistics import mean
from zipfile import ZipFile

HERE = Path(__file__).resolve().parent
OUTPUT = HERE.parents[1] / "shared/mobility/station_flow.json"
WFS = (
    "https://wfs.geosampa.prefeitura.sp.gov.br/geoserver/geoportal/wfs?"
    "service=WFS&version=2.0.0&request=GetFeature&typeNames=geoportal:estacao_"
    "{}&outputFormat=csv&srsName=EPSG:4326"
)
SOURCES = {
    "entradas.csv": (
        "https://transparencia.metrosp.com.br/sites/default/files/"
        "Entrada%20de%20Passageiros%20por%20Esta%C3%A7%C3%A3o%20-%20"
        "Di%C3%A1ria%20-%202026_8.csv"
    ),
    "embarques.zip": (
        "https://www.cptm.sp.gov.br/dx/api/dam/v1/collections/"
        "da14058d-bdcb-4734-b2bb-4c81c00238b7/items/"
        "0eb3cb6b-d100-4b28-a99c-158d28a1f1b3/renditions/"
        "68649cab-f144-4156-bb9d-5fa090a05874?binary=true"
    ),
    "metro.csv": WFS.format("metro"),
    "trem.csv": WFS.format("trem"),
}
METRO, CPTM = "Metrô", "CPTM"
MONTHS = {METRO: "2026-11", CPTM: "2026-10"}
MONTH_NAMES = (
    "",
    "Janeiro",
    "Fevereiro",
    "Março",
    "Abril",
    "Maio",
    "Junho",
    "Julho",
    "Agosto",
    "Setembro",
    "Outubro",
    "Novembro",
    "Dezembro",
)
METRO_LINES = (1, 2, 3, 15)
CPTM_LINES = (10, 11, 12, 13)


def period(operator: str) -> tuple:
    year, month = map(int, MONTHS[operator].split("-"))
    return year, month, monthrange(year, month)[1]


def metro_totals(data: bytes) -> dict:
    year, month, days_in_month = period(METRO)
    label = f"{MONTH_NAMES[month][:3].upper()}/{year} (MIL)"
    rows = list(csv.reader(io.StringIO(data.decode("cp1252")), delimiter=";"))
    [start] = [i for i, row in enumerate(rows) if row and label in row[0]]
    headers = [field.strip() for field in rows[start + 1]]
    total = next(i for i in range(start + 2, len(rows)) if rows[i][0] == "Total")
    offsets = [i for i, field in enumerate(headers) if field == "DIA"]
    result = {}
    if len(offsets) != len(METRO_LINES):
        raise ValueError("Quantidade inesperada de linhas no CSV do Metrô.")
    for line, begin in zip(METRO_LINES, offsets):
        heading = rows[start][begin]
        if f"LINHA {line}-" not in heading or label not in heading:
            raise ValueError(f"Mês, linha ou unidade inesperada: {heading}")
        days = [row[begin] for row in rows[start + 2 : total] if row[begin]]
        if (
            days != list(map(str, range(1, days_in_month + 1)))
            or rows[total][begin] != "Total"
        ):
            raise ValueError("Mês incompleto no CSV do Metrô.")
        end = headers.index("TOTAL", begin)
        values = rows[total][begin + 1 : end + 1]
        if not all(re.fullmatch(r"\d+,\d", value) for value in values):
            raise ValueError("As entradas precisam estar em décimos de milhar.")
        counts = [int(value.replace(",", "")) * 100 for value in values]
        # Cada total publicado foi arredondado para a centena mais próxima.
        if abs(sum(counts[:-1]) - counts[-1]) > 50 * len(counts):
            raise ValueError(f"O total da linha {line} não confere.")
        for code, count in zip(headers[begin + 1 : end], counts):
            if (line, code) in result or count <= 0:
                raise ValueError(f"Estação duplicada ou sem dados: {code}")
            result[line, code] = count
    return result


def cptm_totals(text: str) -> dict:
    year, month, days = period(CPTM)
    header = "Grat. S.B.E. Pagantes Metrô-V4-VM (*) Não Tarifados Total Entradas Total"
    groups = text.split(header)[1:]
    if (
        f"{MONTH_NAMES[month]}/{year % 100:02d}" not in text
        or f"dias 1 a {days}" not in text
        or len(groups) != len(CPTM_LINES)
    ):
        raise ValueError("Mês ou formato inesperado no relatório da CPTM.")
    result = {}
    for line, group in zip(CPTM_LINES, groups):
        body, _, summary = group.partition("Totais do Serviço")
        if len(summary.split()) < 6:
            raise ValueError(f"Total ausente na linha {line}.")
        # Entradas (penúltima coluna), não embarcados (última coluna).
        entries = {}
        for row in body.strip().splitlines():
            name, *columns = row.rsplit(maxsplit=6)
            values = [int(field.replace(".", "")) for field in columns]
            if (
                len(values) != 6
                or name in entries
                or values[4] <= 0
                or abs(sum(values[:4]) - values[4]) > 2
            ):
                raise ValueError(f"Linha inválida na CPTM: {row}")
            entries[name] = values[4]
        expected = int(summary.split()[4].replace(".", ""))
        if not entries or abs(sum(entries.values()) - expected) > len(entries):
            raise ValueError(f"O total da linha {line} não confere.")
        for name, count in entries.items():
            result[line, name] = count
    return result


def positions(data: bytes, lines: tuple) -> dict:
    result = {}
    for row in csv.DictReader(io.StringIO(data.decode("utf-8-sig"))):
        line = int(row["cd_identificador_linha"])
        if line not in lines or row["tx_situacao_metro_trem"] != "OPERANDO":
            continue
        key = (line, row["nm_estacao_metro_trem"].replace(" - ", "-").upper())
        point = re.fullmatch(r"POINT \(([-.\d]+) ([-.\d]+)\)", row["ge_ponto"])
        if not point:
            raise ValueError(f"Coordenada inválida para {key}")
        lng, lat = map(float, point.groups())
        if key in result and result[key] != (lat, lng):
            raise ValueError(f"Coordenadas conflitantes para {key}")
        result[key] = lat, lng
    return result


def stations(counts: dict, coords: dict) -> list:
    # Lista municipal explícita: não inclui estações do restante da RMSP.
    grouped = defaultdict(list)
    used = set()
    with (HERE / "sites.csv").open(encoding="utf-8") as f:
        for row in csv.DictReader(f):
            for line in map(int, row["lines"].split()):
                operator = METRO if line in METRO_LINES else CPTM
                key = (line, row["code"])
                name = row["name"]
                lat, lng = coords[line, name.upper()]
                if key in used or not (-24 < lat < -23.3 and -46.9 < lng < -46.3):
                    raise ValueError(f"Estação duplicada ou posição inválida: {key}")
                used.add(key)
                grouped[operator, name].append((line, counts[key], lat, lng))
    if any(line in METRO_LINES for line, _ in set(counts) - used):
        raise ValueError("O Metrô tem novas estações sem correspondência.")
    result = []
    for (operator, name), rows in grouped.items():
        lines, values, lats, lngs = zip(*rows)
        if max(max(lats) - min(lats), max(lngs) - min(lngs)) > 0.002:
            raise ValueError(f"Estações de integração distantes: {name}")
        _, _, days = period(operator)
        result.append(
            {
                "name": name,
                "lat": round(mean(lats), 6),
                "lng": round(mean(lngs), 6),
                "operator": operator,
                "lines": sorted(lines),
                "month": MONTHS[operator],
                "daily": round(sum(values) / days),
            }
        )
    return result


def build(files: dict) -> dict:
    from pypdf import PdfReader

    year, month, _ = period(CPTM)
    with ZipFile(io.BytesIO(files["embarques.zip"])) as archive:
        [name] = [
            s
            for s in archive.namelist()
            if f"{year} - {month:02d}-" in s and s.endswith(".pdf")
        ]
        [page] = PdfReader(io.BytesIO(archive.read(name))).pages
        trains = cptm_totals(page.extract_text())
    data = stations(
        {**metro_totals(files["entradas.csv"]), **trains},
        {
            **positions(files["metro.csv"], METRO_LINES),
            **positions(files["trem.csv"], CPTM_LINES),
        },
    )
    return {
        "meta": {
            "metric": "entradas/dia, incluindo transferências",
            "months": MONTHS,
            "count": len(data),
            "sha256": {
                name: hashlib.sha256(raw).hexdigest() for name, raw in files.items()
            },
        },
        "stations": data,
    }


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--snapshot", type=Path, help="Pasta para os quatro arquivos originais"
    )
    parser.add_argument("--offline", action="store_true")
    parser.add_argument("--output", type=Path, default=OUTPUT)
    args = parser.parse_args()
    if args.offline and not args.snapshot:
        parser.error("--offline exige --snapshot")
    if args.snapshot:
        args.snapshot.mkdir(parents=True, exist_ok=True)
    files = {}
    for name, url in SOURCES.items():
        if args.offline:
            files[name] = (args.snapshot / name).read_bytes()
        else:
            files[name] = subprocess.check_output(
                ["curl", "-fsSL", "--max-time", "90", "--retry", "2", url]
            )
            if args.snapshot:
                (args.snapshot / name).write_bytes(files[name])
    result = build(files)
    args.output.write_text(
        json.dumps(result, ensure_ascii=False, separators=(",", ":")) + "\n",
        encoding="utf-8",
    )
    print(result["meta"])


if __name__ == "__main__":
    main()
