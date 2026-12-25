"""Publica pontos de apoio e paradas de ônibus do cadastro municipal de São Paulo."""

import json
import subprocess
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import urlencode

from shapely.geometry import shape

DEST = Path(__file__).resolve().parents[1] / "shared/mobility"
WFS = "https://wfs.geosampa.prefeitura.sp.gov.br/geoserver/geoportal/wfs"
BUS = "ponto_onibus"
SITES = {
    "equipamento_policia_civil": "delegacia",
    "equipamento_saude_urgencia_emergencia": "urgencia",
}


def features(layer):
    query = urlencode(
        {
            "service": "WFS",
            "version": "2.0.0",
            "request": "GetFeature",
            "typeNames": "geoportal:" + layer,
            "outputFormat": "application/json",
            "srsName": "EPSG:4326",
            "count": 30000,
        }
    )
    raw = subprocess.check_output(
        ["curl", "-fsSL", "--max-time", "120", "--retry", "2", WFS + "?" + query]
    )
    data = json.loads(raw)
    if not data["features"] or len(data["features"]) != int(data["numberMatched"]):
        raise ValueError(f"Resposta incompleta em {layer}. Verifique a paginação WFS.")
    return data["features"]


def download(layer):
    for feature in features(layer):
        geometry = feature["geometry"]
        if geometry["type"] != "Point":
            raise ValueError(f"Geometria inesperada em {layer}")
        lng, lat = geometry["coordinates"][:2]
        if not (-24.1 < lat < -23.2 and -47 < lng < -46.2):
            raise ValueError(f"Coordenadas fora da região esperada {lat}, {lng}")
        yield round(lat, 5), round(lng, 5), feature["properties"]


def publish(name, layers, points):
    meta = {
        "source": "Prefeitura de São Paulo · GeoSampa",
        "source_url": WFS,
        "layers": layers,
        "license": "CC BY-SA 4.0",
        "license_url": "https://creativecommons.org/licenses/by-sa/4.0/",
        "accessed": datetime.now(timezone.utc).date().isoformat(),
        "count": len(points),
    }
    DEST.mkdir(parents=True, exist_ok=True)
    target = DEST / (name + ".json")
    payload = json.dumps(
        {"meta": meta, "points": points}, ensure_ascii=False, separators=(",", ":")
    )
    target.write_text(payload + "\n", encoding="utf-8")
    print(f"{target.name} · {len(points)} pontos")


def districts():
    rows = []
    for feature in features("distrito_municipal"):
        prop = feature["properties"]
        polygon = shape(feature["geometry"])
        if not polygon.is_valid:
            # O WFS traz segmentos de ida e volta em Cidade Tiradentes e Lajeado.
            repaired = polygon.buffer(0)
            if not polygon.area or abs(repaired.area / polygon.area - 1) > 1e-8:
                raise ValueError("Reparo alterou a área do distrito.")
            polygon = repaired
        if polygon.geom_type != "Polygon" or polygon.interiors or not polygon.is_valid:
            raise ValueError("Limite distrital incompatível.")
        # Somente navegação. O recorte dos BOs usa a malha do IBGE sem simplificação.
        ring = polygon.simplify(0.00008).exterior
        anchor = polygon.representative_point()
        rows.append(
            {
                "name": prop["nm_distrito_municipal"],
                "center": [round(anchor.y, 5), round(anchor.x, 5)],
                "ring": [[round(y, 5), round(x, 5)] for x, y in ring.coords],
            }
        )
    if len({row["name"] for row in rows}) != 96:
        raise ValueError("Verifique o cadastro de distritos municipais.")
    return sorted(rows, key=lambda row: row["name"])


def main():
    bus = []
    for lat, lng, record in download(BUS):
        name = record["nm_ponto_onibus"] or record["tx_endereco_ponto_onibus"]
        bus.append(
            [
                lat,
                lng,
                str(record["cd_identificador_ponto_onibus"]),
                (name or "").strip(),
            ]
        )
    sites = []
    for layer, kind in SITES.items():
        for lat, lng, record in download(layer):
            sites.append(
                {
                    "id": f"{kind}-{record['cd_identificador']}",
                    "type": kind,
                    "name": record["nm_equipamento"].strip(),
                    "address": (record["tx_endereco_equipamento"] or "").strip(),
                    "lat": lat,
                    "lng": lng,
                }
            )
    publish("districts", ["distrito_municipal"], districts())
    publish("bus", [BUS], sorted(bus))
    publish("support", list(SITES), sorted(sites, key=lambda s: s["id"]))


if __name__ == "__main__":
    main()
