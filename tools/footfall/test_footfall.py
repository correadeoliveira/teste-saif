"""Testes sem rede para a extração da CET e o artefato publicado."""

import json
import unittest
from datetime import date

from tools.footfall import build

# Uma página sintética segue o formato do anexo, inclusive a inversão da ordem dos lados.
PAIR = """
Via teste 03/07/2019 Ímpar
16:30-17:30 1.234
17:30-18:30 432
18:30-19:30 20
Via teste 03/07/2019 Par
16:30-17:30 11
17:30-18:30 20
18:30-19:30 0
"""
PAGE = PAIR * 3


class FootfallTest(unittest.TestCase):
    def test_published_axes_are_local_to_their_survey(self):
        data = json.loads(build.OUTPUT.read_text(encoding="utf-8"))
        self.assertEqual(data["meta"]["sites_with_lines"], 20)
        for site, point in zip(build.read_sites(), data["points"]):
            number = int(site["site"])
            with self.subTest(site=number):
                lines = point["lines"]
                self.assertEqual(lines, json.loads(site["lines"]))
                expected = (
                    0 if number in {3, 6, 8, 24} else 2 if number in {9, 11} else 1
                )
                self.assertEqual(len(lines), expected)
                for line in lines:
                    self.assertGreaterEqual(len(line), 2)
                    self.assertNotEqual(line[0], line[-1])
                    for lat, lng in line:
                        self.assertLess(abs(point["lat"] - lat), 0.003)
                        self.assertLess(abs(point["lng"] - lng), 0.003)

    def test_combines_sidewalks_without_resampling(self):
        records = build.extract_page(PAGE, "evening")
        self.assertEqual(len(records), 3)
        self.assertEqual(
            records[0],
            {
                "eveningDate": "2019-07-03",
                "eveningStart": "16:30",
                "eveningEnd": "19:30",
                "hourly": [1245, 452, 20],
                "evening": 1717,
            },
        )

    def test_rejects_missing_malformed_or_unpaired_rows(self):
        for malformed in [
            PAIR * 2,
            PAGE.replace("Ímpar", "Par", 1),
            PAGE.replace("03/07", "04/07", 1),
            PAGE.replace("1.234", "1.23", 1),
            PAGE.replace("16:30", "17:00", 1),
            PAGE.replace("17:30-18:30", "17:45-18:45"),
        ]:
            with self.subTest(text=malformed), self.assertRaises(ValueError):
                build.extract_page(malformed, "evening")

    def test_rejects_changed_document_before_associating_sites(self):
        with self.assertRaisesRegex(ValueError, "relatório mudou"):
            build.build(b"%PDF fake", build.read_sites())

    def test_published_sites_and_periods(self):
        data = json.loads(build.OUTPUT.read_text(encoding="utf-8"))
        self.assertEqual(data["meta"]["source_sha256"], build.SHA256)
        self.assertEqual(data["meta"]["year"], 2019)
        self.assertEqual(data["meta"]["geometry_license"], "CC BY-SA 4.0")
        points = data["points"]
        self.assertEqual(data["count"], len(points))
        self.assertEqual(len(points), 24)
        self.assertEqual(len({(p["lat"], p["lng"]) for p in points}), 24)
        for i, (site, point) in enumerate(zip(build.read_sites(), points), start=1):
            with self.subTest(site=i):
                self.assertEqual(point["name"], site["name"])
                self.assertEqual(point["segment"], site["segment"])
                self.assertEqual(point["lat"], float(site["lat"]))
                self.assertEqual(point["lng"], float(site["lng"]))
                self.assertTrue(-23.8 < point["lat"] < -23.4)
                self.assertTrue(-46.8 < point["lng"] < -46.3)
                for period in ["morning", "evening"]:
                    self.assertEqual(
                        date.fromisoformat(point[period + "Date"]).year, 2019
                    )
                self.assertEqual(
                    (point["morningStart"], point["morningEnd"]), ("07:00", "10:00")
                )
                expected = (
                    ("16:30", "19:30") if i in {9, 10, 16, 21} else ("17:00", "20:00")
                )
                self.assertEqual((point["eveningStart"], point["eveningEnd"]), expected)
                hourly = point["hourly"]
                self.assertEqual(len(hourly), 6)
                self.assertTrue(all(isinstance(n, int) and n >= 0 for n in hourly))
                self.assertEqual(sum(hourly[:3]), point["morning"])
                self.assertEqual(sum(hourly[3:]), point["evening"])

        # Conferência dos anexos nas páginas 158, 169 e 174 do PDF.
        self.assertEqual(points[2]["hourly"][:3], [3340, 3137, 2092])
        self.assertEqual(points[8]["hourly"][3:], [116, 209, 80])
        self.assertEqual(points[21]["hourly"][3:], [3056, 2505, 1486])
        self.assertEqual(sum(p["morning"] for p in points), 60141)
        self.assertEqual(sum(p["evening"] for p in points), 79461)
