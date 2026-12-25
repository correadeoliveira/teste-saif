"""Export the municipal GeoSampa lighting inventory to an offline viewport index."""

from __future__ import annotations

import argparse
import base64
import csv
import hashlib
import io
import json
import re
import subprocess
from collections import defaultdict
from datetime import date
from pathlib import Path
from xml.etree import ElementTree

OUTPUT = Path(__file__).resolve().parents[1] / "shared/mobility/lighting.json"
WFS = (
    "https://wfs.geosampa.prefeitura.sp.gov.br/geoserver/geoportal/wfs"
    "?service=WFS&version=2.0.0&request=GetFeature&typeNames=geoportal:iluminacao_publica"
)
ID = "cd_identificador_iluminacao_publica"
CSV = (
    f"{WFS}&outputFormat=csv&srsName=EPSG:4326"
    f"&propertyName={ID},ge_ponto,dc_tipo_iluminacao_publica,dt_carga,sg_fonte_original"
    f"&sortBy={ID}"
)
PAGE_SIZE = 30_000  # GeoSampa caps larger responses.
POINT = re.compile(r"POINT \(([-.0-9]+) ([-.0-9]+)\)")


def fetch(url: str, snapshot: Path | None, name: str, offline: bool) -> bytes:
    if offline:
        return (snapshot / name).read_bytes()
    content = subprocess.check_output(
        [
            "curl",
            "--fail",
            "--location",
            "--compressed",
            "--silent",
            "--show-error",
            "--retry",
            "2",
            "--max-time",
            "120",
            url,
        ]
    )
    if snapshot:
        (snapshot / name).write_bytes(content)
    return content


def coordinates(wkt: str) -> tuple[int, int]:
    match = POINT.fullmatch(wkt)
    if not match:
        raise ValueError(f"Invalid GeoSampa point: {wkt!r}")
    lng, lat = map(float, match.groups())
    # Reject incorrect CRS or flipped axes. This is a sanity check, not a city clip.
    if not (-24.1 <= lat <= -23.3 and -46.9 <= lng <= -46.3):
        raise ValueError(f"Unexpected position for São Paulo: {wkt!r}")
    return round(lat * 100_000), round(lng * 100_000)


def pack(positions: dict, meta: dict) -> dict:
    types = sorted(set(positions.values()))
    if len(types) > 16:
        raise ValueError("The lighting index supports at most 16 distinct labels")
    codes = {label: code for code, label in enumerate(types)}
    cells = defaultdict(bytearray)
    for (lat, lng), label in sorted(positions.items()):
        y, dy = divmod(lat, 1000)
        x, dx = divmod(lng, 1000)
        # 4 bits for the technology and 10 for each offset. See shared/web/lighting.js.
        word = (codes[label] << 20) | (dy << 10) | dx
        cells[f"{y},{x}"].extend(word.to_bytes(3, "big"))
    meta["count"] = len(positions)
    meta["bounds"] = {
        "south": min(positions)[0] / 100_000,
        "west": min(lng for _, lng in positions) / 100_000,
        "north": max(positions)[0] / 100_000,
        "east": max(lng for _, lng in positions) / 100_000,
    }
    return {
        "meta": meta,
        "types": types,
        "cells": {
            key: base64.b64encode(buf).decode("ascii") for key, buf in cells.items()
        },
    }


def build(snapshot: Path | None = None, offline: bool = False) -> dict:
    hits = ElementTree.fromstring(
        fetch(WFS + "&resultType=hits", snapshot, "hits.xml", offline)
    )
    expected = int(hits.attrib["numberMatched"])
    if expected <= 0:
        raise ValueError("Empty GeoSampa inventory")
    accessed = date.fromisoformat(hits.attrib["timeStamp"][:10])
    digest = hashlib.sha256()
    positions = {}
    previous_id = -1
    loaded = None
    for start in range(0, expected, PAGE_SIZE):
        url = f"{CSV}&count={PAGE_SIZE}&startIndex={start}"
        raw = fetch(url, snapshot, f"page{start}.csv", offline)
        digest.update(raw)
        seen = 0
        for row in csv.DictReader(io.StringIO(raw.decode("utf-8-sig"))):
            identifier = int(row[ID])
            if identifier <= previous_id:
                raise ValueError(f"Repeated or unsorted GeoSampa ID: {identifier}")
            previous_id = identifier
            if loaded is None:
                loaded = date.fromisoformat(row["dt_carga"]).isoformat()
            if row["dt_carga"] != loaded or row["sg_fonte_original"] != "SMUL/ILUME":
                raise ValueError(f"Inconsistent source or release at ID {identifier}")
            kind = row["dc_tipo_iluminacao_publica"].strip()
            if not kind or " / " in kind:
                raise ValueError(f"Unexpected technology at ID {identifier}")
            point = coordinates(row["ge_ponto"])
            other = positions.get(point)
            if other and other != kind:
                kind = " / ".join(sorted(set(other.split(" / ")) | {kind}))
            positions[point] = kind
            seen += 1
        if seen != min(PAGE_SIZE, expected - start):
            raise ValueError(
                f"Incomplete GeoSampa page at offset {start}: {seen} records"
            )

    return pack(
        positions,
        {
            "source": "Prefeitura de São Paulo · GeoSampa / SMUL/ILUME",
            "source_url": WFS,
            "license": "CC BY-SA 4.0",
            "license_url": "https://creativecommons.org/licenses/by-sa/4.0/",
            "changes": "EPSG:4326, posições agrupadas a cinco casas decimais, índice por célula",
            "date": loaded,
            "accessed": accessed.isoformat(),
            "source_count": expected,
            "source_sha256": digest.hexdigest(),
        },
    )


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    options = parser.add_mutually_exclusive_group()
    options.add_argument(
        "--save-pages", type=Path, help="Save raw WFS pages in a new directory"
    )
    options.add_argument(
        "--offline", type=Path, help="Replay a directory saved by --save-pages"
    )
    parser.add_argument("--output", type=Path, default=OUTPUT)
    args = parser.parse_args()
    if args.save_pages:
        args.save_pages.mkdir(parents=True)
    result = build(args.save_pages or args.offline, offline=bool(args.offline))
    args.output.parent.mkdir(parents=True, exist_ok=True)
    tmp = args.output.with_suffix(".json.tmp")
    tmp.write_text(
        json.dumps(result, ensure_ascii=False, separators=(",", ":")) + "\n",
        encoding="utf-8",
    )
    tmp.replace(args.output)
    print(json.dumps(result["meta"], ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
