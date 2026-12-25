"""Validação offline dos turnos e dos trechos de travessia da Ciclocidade."""

import json
import math
import unittest
from importlib.util import find_spec
from pathlib import Path
from tempfile import TemporaryDirectory

from tools.counts_sp.build import COUNTS, OUTPUT, build, clip_axis, read_counts, source


def csv_sample():
    # Dois sentidos em cada turno. Os totais batem com a tabela 17 do relatório.
    header = (
        "codigo_local,data,período,pedestre_sentido1,pedestre_sentido2,pedestre_total"
    )
    rows = [header]
    for i in range(17):
        for period, total in (("manhã", 233), ("tarde", 302 if i == 0 else 296)):
            rows.append(f"P{i},2026-04-30,{period},100.0,{total - 100}.0,{total}")
    return ("\n".join(rows) + "\n,,,,,8999\n").encode()


class CountTest(unittest.TestCase):
    def test_sum_row_is_not_a_site(self):
        counts = read_counts(csv_sample())
        self.assertEqual(len(counts), 17)
        self.assertEqual(
            counts["P0"], {"date": "2026-04-30", "morning": 233, "evening": 302}
        )

    def test_vehicle_columns_never_contribute_to_pedestrian_totals(self):
        original = csv_sample()
        lines = original.splitlines()
        mixed = b"\n".join(
            [lines[0] + b",carros", *(row + b",9999" for row in lines[1:])]
        )
        self.assertEqual(read_counts(mixed), read_counts(original))
        with self.assertRaisesRegex(ValueError, "pedestres"):
            read_counts(original.replace(b"pedestre_", b"veiculo_"))

    def test_invalid_rows_never_change_coverage_or_totals(self):
        data = csv_sample()
        for bad in (
            data.replace(b"8999", b"9000"),
            data.replace(b"133.0", b"134.0", 1),
            data.replace(b"133.0,233", b"134.0,234", 1),
            data.replace(b"2026-04-30", b"2026-04-28", 1),
            data.replace(b"tarde", "manhã".encode(), 1),
            data.replace(b"P0,", b",", 1),
            data.replace(b"P1,", b"P0,", 2),
        ):
            with self.assertRaises(ValueError):
                read_counts(bad)

    def test_input_must_match_publisher_checksum(self):
        with TemporaryDirectory() as temp:
            Path(temp, COUNTS).write_bytes(csv_sample())
            with self.assertRaisesRegex(ValueError, "manifesto"):
                source(COUNTS, Path(temp))

    def test_location_integrity(self):
        data = {
            "crs": {"properties": {"name": "urn:ogc:def:crs:OGC:1.3:CRS84"}},
            "features": [],
        }
        with self.assertRaisesRegex(ValueError, "Faltam coordenadas"):
            build(read_counts(csv_sample()), data)
        data["crs"]["properties"]["name"] = "EPSG:31983"
        with self.assertRaisesRegex(ValueError, "CRS84"):
            build(read_counts(csv_sample()), data)

    def test_published_counts_and_spatial_limits(self):
        payload = json.loads(OUTPUT.read_text(encoding="utf-8"))
        sites = {s["code"]: s for s in payload["sites"]}
        self.assertEqual(len(sites), 17)
        self.assertEqual(len(payload["sites"]), len(sites))
        self.assertEqual(sum(p["morning"] for p in sites.values()), 3961)
        self.assertEqual(sum(p["evening"] for p in sites.values()), 5038)
        self.assertEqual(sites["ZO1-029-C"]["evening"], 1261)
        self.assertEqual(sites["ZL1-008"]["date"], "2026-05-05")
        self.assertEqual(payload["meta"]["morningStart"], 420)
        self.assertEqual(payload["meta"]["eveningStart"], 1020)
        self.assertEqual(payload["meta"]["durationMinutes"], 180)
        self.assertEqual(
            {code for code, p in sites.items() if not p["axes"]},
            {"ZO1-029-C", "ZS2-020", "ZS2-022"},
        )
        for p in sites.values():
            self.assertNotIn("hourly", p)
            for axis in p["axes"]:
                self.assertGreaterEqual(len(axis), 2)
                for y, x in axis:
                    radius = math.hypot(
                        (y - p["lat"]) * 110750, (x - p["lng"]) * 102050
                    )
                    self.assertLessEqual(radius, 80.02)

    @unittest.skipUnless(find_spec("shapely"), "A geração de eixos usa Shapely")
    def test_reject_unrelated_road_and_preserve_bends(self):
        with self.assertRaisesRegex(ValueError, "não confirmado"):
            clip_axis([[0.001, 0], [0.003, 0]], 0, 0)
        section = clip_axis([[0, -0.005], [0, 0], [0.005, 0]], 0, 0)
        self.assertEqual(section[1], [0, 0])
        self.assertAlmostEqual(section[0][1] * 102050, -55, places=2)
        self.assertAlmostEqual(section[-1][0] * 110750, 55, places=2)


if __name__ == "__main__":
    unittest.main()
