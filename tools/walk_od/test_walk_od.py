"""Testes sem rede ou dependências GIS para os agregados da Pesquisa OD."""

import json
import unittest
from pathlib import Path

from tools.walk_od import build

TRIP = {
    "MODOPRIN": 17,
    "MODO1": 17,
    "MODO2": 0,
    "MODO3": 0,
    "MODO4": 0,
    "ZONA_O": 1,
    "ZONA_D": 1,
    "H_SAIDA": 6,
    "H_CHEG": 7,
    "FE_VIA": 35.25,
    "DIA_SEM": 2,
}


class WalkingTripsTest(unittest.TestCase):
    def test_intrazonal_walk_has_two_endpoints_but_one_sample(self):
        zones, samples = build.aggregate([TRIP], {1})
        self.assertEqual(samples, 1)
        self.assertEqual(zones[1][1], build.Counts(35.25, 35.25, 1))
        self.assertEqual(zones[1][4], zones[1][1])
        self.assertEqual(zones[1][4].publish(2)["density"], 35.25)

    def test_crossing_periods_preserves_time_of_arrival_and_daily_sample(self):
        zones, _ = build.aggregate([dict(TRIP, H_SAIDA=23, H_CHEG=0)], {1})
        self.assertEqual(zones[1][3], build.Counts(35.25, 0, 1))
        self.assertEqual(zones[1][0], build.Counts(0, 35.25, 1))
        self.assertEqual(zones[1][4].samples, 1)

    def test_only_walks_and_endpoints_in_selected_zones(self):
        zones, samples = build.aggregate(
            [
                dict(TRIP, MODOPRIN=16),
                dict(TRIP, ZONA_O=500, ZONA_D=501),
                dict(TRIP, ZONA_O=500, H_CHEG=12),
                dict(TRIP, ZONA_O=2, ZONA_D=1, H_SAIDA=18, H_CHEG=19),
            ],
            {1, 2},
        )
        self.assertEqual(samples, 2)
        self.assertEqual(zones[1][2], build.Counts(0, 35.25, 1))
        self.assertEqual(zones[1][4], build.Counts(0, 70.5, 2))
        self.assertEqual(zones[2][3], build.Counts(35.25, 0, 1))

    def test_motorized_and_mixed_trips_are_not_walks(self):
        # O modo principal exclui os outros meios, mesmo com acesso a pé.
        other_modes = [dict(TRIP, MODOPRIN=i, MODO2=i) for i in range(1, 17)]
        self.assertEqual(
            build.aggregate([TRIP, *other_modes], {1}), build.aggregate([TRIP], {1})
        )
        for field in build.TRIP_MODES:
            with (
                self.subTest(field=field),
                self.assertRaisesRegex(ValueError, "etapas"),
            ):
                build.aggregate([dict(TRIP, **{field: 9})], {1})

    def test_bad_weights_times_zones_and_changed_source_fail_closed(self):
        for field, value in [
            ("FE_VIA", 0),
            ("FE_VIA", float("nan")),
            ("FE_VIA", None),
            ("H_SAIDA", 24),
            ("H_CHEG", -1),
            ("ZONA_D", None),
            ("DIA_SEM", 7),
        ]:
            with self.subTest(field=field, value=value), self.assertRaises(ValueError):
                build.aggregate([dict(TRIP, **{field: value})], {1})
        with self.assertRaisesRegex(ValueError, "Anexo alterado"):
            build.build(Path(__file__))

    def test_published_coverage_estimates_and_rings(self):
        result = json.loads(build.DEST.read_text(encoding="utf-8"))
        meta, zones = result["meta"], result["zones"]
        self.assertEqual(meta["kind"], "walking_trip_ends")
        self.assertEqual(meta["sha256"], build.SHA256)
        self.assertEqual(meta["periodStartHours"], [0, 6, 12, 18])
        self.assertEqual(meta["samples"], 20091)
        self.assertEqual((meta["departures"], meta["arrivals"]), (5515179, 5517064))
        self.assertEqual(len(zones), meta["count"])
        self.assertEqual({zone["id"] for zone in zones}, set(range(1, 344)))
        self.assertEqual(len({zone["district"] for zone in zones}), 96)
        self.assertEqual(sum(zone["samples"] >= 10 for zone in zones), 330)
        self.assertEqual(sum(zone["samples"] == 0 for zone in zones), 9)
        for zone in zones:
            with self.subTest(zone=zone["id"]):
                self.assertEqual(len(zone["periods"]), 4)
                self.assertGreater(zone["areaKm2"], 0)
                for count in [zone, *zone["periods"]]:
                    self.assertGreaterEqual(count["samples"], 0)
                    self.assertEqual(count["samples"] == 0, count["density"] == 0)
                    # A densidade usa valores anteriores ao arredondamento de partidas e chegadas.
                    self.assertAlmostEqual(
                        count["density"] * zone["areaKm2"],
                        count["departures"] + count["arrivals"],
                        delta=1 + zone["areaKm2"] * 0.005,
                    )
                for key in ("departures", "arrivals"):
                    self.assertAlmostEqual(
                        sum(period[key] for period in zone["periods"]),
                        zone[key],
                        delta=2,
                    )
                (ring,) = zone["rings"]
                self.assertGreaterEqual(len(ring), 4)
                self.assertEqual(ring[0], ring[-1])
                self.assertTrue(
                    all(-24.1 < lat < -23.2 and -47 < lon < -46.2 for lat, lon in ring)
                )
