"""Offline fixtures exercising the same WFS pagination and packing as production."""

from __future__ import annotations

import base64
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from tools import lighting

HEADER = (
    "FID,cd_identificador_iluminacao_publica,dc_tipo_iluminacao_publica,"
    "ge_ponto,dt_carga,sg_fonte_original\n"
)
ROWS = (
    "a,1,LED,POINT (-46.640001 -23.560001),2026-10-21,SMUL/ILUME\n"
    "b,2,LED,POINT (-46.64 -23.56),2026-10-21,SMUL/ILUME\n"
)
LAST = "c,5,Sódio,POINT (-46.64001 -23.56001),2026-10-21,SMUL/ILUME\n"


class LightingTest(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.path = Path(directory.name)
        (self.path / "hits.xml").write_text(
            '<FeatureCollection numberMatched="3" timeStamp="2026-12-25T00:00:00Z"/>'
        )
        (self.path / "page0.csv").write_text(HEADER + ROWS, encoding="utf-8")
        self.last = self.path / "page2.csv"
        self.last.write_text(HEADER + LAST, encoding="utf-8")

    def build(self):
        with patch.object(lighting, "PAGE_SIZE", 2):
            return lighting.build(self.path, offline=True)

    def test_replay_groups_coordinates_but_keeps_both_counts(self):
        data = self.build()
        self.assertEqual(data, self.build())
        self.assertEqual(data["meta"]["count"], 2)
        self.assertEqual(data["meta"]["source_count"], 3)
        self.assertEqual(data["types"], ["LED", "Sódio"])
        self.assertEqual(base64.b64decode(data["cells"]["-2356,-4664"]), bytes(3))
        self.assertEqual(
            base64.b64decode(data["cells"]["-2357,-4665"]), bytes([0x1F, 0x9F, 0xE7])
        )

    def test_coincident_technologies_are_preserved(self):
        self.last.write_text(
            HEADER + LAST.replace("-46.64001 -23.56001", "-46.64 -23.56"),
            encoding="utf-8",
        )
        self.assertEqual(self.build()["types"], ["LED / Sódio"])

    def test_invalid_pages_are_never_published(self):
        for bad in [
            "",
            LAST.replace(",5,", ",2,"),
            LAST.replace("2026-10-21", "2026-10-22"),
            LAST.replace("SMUL/ILUME", "unknown"),
            LAST.replace("-46.64001 -23.56001", "-23.56001 -46.64001"),
            LAST.replace("POINT", "MULTIPOINT"),
            LAST.replace("Sódio", ""),
        ]:
            with self.subTest(row=bad), self.assertRaises(ValueError):
                self.last.write_text(HEADER + bad, encoding="utf-8")
                self.build()
