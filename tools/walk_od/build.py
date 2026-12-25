"""Publica apenas agregados de viagens inteiramente a pé da OD 2023 do Metrô."""

import argparse
import hashlib
import io
import json
import math
import subprocess
from dataclasses import dataclass
from pathlib import Path
from tempfile import TemporaryDirectory
from zipfile import ZipFile

URL = "https://transparencia.metrosp.com.br/sites/default/files/Site_190225_PesquisaOD2023.zip"
SHA256 = "1844d38ad83c86cbb679f24c04e317aa49704c5009f8e5a0d0246f026f06bd9d"
DEST = Path(__file__).resolve().parents[2] / "shared/mobility/walk_od.json"
ZONES = "Site_190225/002_Site Metro Mapas_190225/Shape/Zonas_2023"
TRIPS = "Site_190225/Banco2023_divulgacao_190225.dbf"
TABLES = "Site_190225/Tabelas_Site_OD2023_REV_190225.xlsx"
WALKING = 17
TRIP_MODES = ("MODO1", "MODO2", "MODO3", "MODO4")
FIELDS = [
    "MODOPRIN",
    *TRIP_MODES,
    "ZONA_O",
    "ZONA_D",
    "FE_VIA",
    "H_SAIDA",
    "H_CHEG",
    "DIA_SEM",
]


@dataclass
class Counts:
    departures: float = 0
    arrivals: float = 0
    samples: int = 0

    def publish(self, area):
        return {
            "departures": round(self.departures),
            "arrivals": round(self.arrivals),
            "samples": self.samples,
            "density": round((self.departures + self.arrivals) / area, 2),
        }


def aggregate(records, zone_ids):
    # Índices 0..3 para intervalos de seis horas e 4 para o dia inteiro.
    counts = {zone: [Counts() for _ in range(5)] for zone in zone_ids}
    samples = 0
    for trip in records:
        if trip["MODOPRIN"] != WALKING:
            continue
        # A viagem deve ter sido toda a pé. Não publicar um trecho de acesso
        # a um carro, trem ou ônibus como se fosse uma caminhada completa.
        if tuple(trip[field] for field in TRIP_MODES) != (WALKING, 0, 0, 0):
            raise ValueError("Viagem classificada a pé com etapas incompatíveis na OD.")
        weight = trip["FE_VIA"]
        if (
            not weight
            or not math.isfinite(weight)
            or weight <= 0
            or trip["DIA_SEM"] not in range(2, 7)
        ):
            raise ValueError("Peso ou dia da semana inválido na OD.")
        visited = set()
        for zone, hour, departure in (
            (trip["ZONA_O"], trip["H_SAIDA"], True),
            (trip["ZONA_D"], trip["H_CHEG"], False),
        ):
            if zone not in range(1, 528) or hour not in range(24):
                raise ValueError("Zona ou hora inválida na OD.")
            if zone not in counts:
                continue
            for period in (hour // 6, 4):
                bucket = counts[zone][period]
                if departure:
                    bucket.departures += weight
                else:
                    bucket.arrivals += weight
                # Uma viagem intrazonal tem duas pontas, mas é uma só observação.
                if (zone, period) not in visited:
                    bucket.samples += 1
                    visited.add((zone, period))
        samples += bool(visited)
    return counts, samples


def check_tables(archive, counts):
    """Confere as estimativas antes de arredondá-las com as duas tabelas do Metrô."""
    from openpyxl import load_workbook

    workbook = load_workbook(
        io.BytesIO(archive.read(TABLES)), read_only=True, data_only=True
    )
    for sheet, field in (("Tab16", "departures"), ("Tab21", "arrivals")):
        rows = workbook[sheet].iter_rows(min_row=8, max_row=536, values_only=True)
        if next(rows)[13] != "A pé":
            raise ValueError(f"Verifique a coluna N da tabela {sheet}.")
        next(rows)
        published = {row[0]: (row[13] or 0) for row in rows}
        for zone, totals in counts.items():
            if abs(getattr(totals[4], field) - published[zone]) > 0.0001:
                raise ValueError(
                    f"Expansão diferente da tabela {sheet} na zona {zone}."
                )
    workbook.close()


def boundaries(features, projection):
    """Simplifica cada divisa uma só vez para manter zonas adjacentes encaixadas."""
    import shapely
    from pyproj import Transformer
    from shapely.geometry import Polygon, shape
    from shapely.ops import polygonize

    originals = []
    for feature in features:
        raw = shape(feature.shape.__geo_interface__)
        poly = raw.buffer(0) if not raw.is_valid else raw
        # Marsilac vem acompanhado de lascas de até 14 m² no cadastro.
        if poly.geom_type == "MultiPolygon":
            poly = max(poly.geoms, key=lambda part: part.area)
        if poly.interiors or abs(1 - poly.area / raw.area) > 0.00001:
            raise ValueError("Reparo incompatível com a malha OD.")
        originals.append(poly)
    edges = shapely.union_all([p.exterior for p in originals], grid_size=0.1)
    arcs = shapely.simplify(shapely.line_merge(edges), 8, preserve_topology=False)
    tree = shapely.STRtree(originals)
    project = Transformer.from_crs(projection, 4326, always_xy=True)
    rings = {}
    for piece in polygonize(shapely.union_all(shapely.get_parts(arcs))):
        if (
            piece.area < 100_000
        ):  # Resíduos. A menor zona da cidade tem mais de 300.000 m².
            continue
        (index,) = tree.query(piece.representative_point(), predicate="within")
        if (
            index in rings
            or piece.interiors
            or abs(1 - piece.area / originals[index].area) > 0.015
        ):
            raise ValueError("Distorção na malha simplificada.")
        rings[index] = [
            [round(lat, 5), round(lon, 5)]
            for lon, lat in project.itransform(piece.exterior.coords)
        ]
    polygons = [Polygon(r) for r in rings.values()]
    if len(rings) != len(features) or not all(p.is_valid for p in polygons):
        raise ValueError("Malha OD incompleta ou inválida.")
    if sum(p.area for p in polygons) - shapely.union_all(polygons).area > 1e-10:
        raise ValueError("Sobreposição na malha OD publicada.")
    return rings


def build(path):
    digest = hashlib.sha256()
    with path.open("rb") as source:
        for chunk in iter(lambda: source.read(1024 * 1024), b""):
            digest.update(chunk)
    if digest.hexdigest() != SHA256:
        raise ValueError("Anexo alterado. Verifique a revisão e o dicionário de dados.")
    import shapefile

    with (
        ZipFile(path) as archive,
        shapefile.Reader(
            shp=io.BytesIO(archive.read(ZONES + ".shp")),
            dbf=io.BytesIO(archive.read(ZONES + ".dbf")),
            encoding="cp1252",
        ) as municipal,
    ):
        features = [
            f for f in municipal.iterShapeRecords() if f.record.NumeroMuni == 36
        ]
        ids = {f.record.NumeroZona for f in features}
        if len(ids) != 343 or len({f.record.NumDistrit for f in features}) != 96:
            raise ValueError("Cobertura municipal inesperada.")
        rings = boundaries(features, archive.read(ZONES + ".prj").decode("ascii"))
        with shapefile.Reader(
            dbf=io.BytesIO(archive.read(TRIPS)), encoding="cp1252"
        ) as trips:
            counts, samples = aggregate(trips.iterRecords(fields=FIELDS), ids)
        check_tables(archive, counts)
    zones = []
    for index, feature in enumerate(features):
        zone = feature.record
        area = round(zone.Area_ha_2 / 100, 4)
        totals = counts[zone.NumeroZona]
        zones.append(
            {
                "id": zone.NumeroZona,
                "name": zone.NomeZona,
                "district": zone.NomeDistri,
                "areaKm2": area,
                **totals[4].publish(area),
                "periods": [item.publish(area) for item in totals[:4]],
                "rings": [rings[index]],
            }
        )
    meta = {
        "source": "Companhia do Metrô de São Paulo · Pesquisa Origem e Destino 2023",
        "source_url": URL,
        "sha256": SHA256,
        "survey": ["2023-08", "2024-05"],
        "revision": "2025-02-19",
        "kind": "walking_trip_ends",
        "periodStartHours": [0, 6, 12, 18],
        "unit": "Partidas e chegadas de viagens a pé por km² em dia útil",
        "samples": samples,
        "departures": round(sum(items[4].departures for items in counts.values())),
        "arrivals": round(sum(items[4].arrivals for items in counts.values())),
        "count": len(zones),
    }
    return {"meta": meta, "zones": zones}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--archive", type=Path, help="Cópia local do arquivo ZIP revisado do Metrô."
    )
    args = parser.parse_args()
    with TemporaryDirectory() as folder:
        path = args.archive or Path(folder) / "od.zip"
        if args.archive is None:
            subprocess.run(
                [
                    "curl",
                    "-fsSL",
                    "--retry",
                    "2",
                    "--max-time",
                    "240",
                    URL,
                    "-o",
                    str(path),
                ],
                check=True,
            )
        result = build(path)
    payload = json.dumps(
        result, ensure_ascii=False, separators=(",", ":"), allow_nan=False
    )
    DEST.parent.mkdir(parents=True, exist_ok=True)
    DEST.write_text(payload + "\n", encoding="utf-8")
    print(result["meta"])


if __name__ == "__main__":
    main()
