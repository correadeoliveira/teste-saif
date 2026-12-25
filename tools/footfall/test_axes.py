"""Valida o recorte em coordenadas métricas, sem consultar o WFS."""

import unittest
from importlib.util import find_spec

from tools.footfall.build import clip_axes


@unittest.skipUnless(find_spec("shapely"), "Instale Shapely para testar o recorte")
class ClipAxesTest(unittest.TestCase):
    def setUp(self):
        from shapely.geometry import MultiLineString

        self.lines = MultiLineString
        self.start = self.lines([[(0, -20), (0, 20)]])
        self.end = self.lines([[(100, -20), (100, 20)]])

    def test_retains_official_vertices_and_clips_both_carriageways(self):
        road = self.lines(
            [
                [(-10, 0), (20, 0), (40, 3)],
                [(110, 0), (60, 0), (40, 3)],
                [(110, -10), (-10, -10)],
            ]
        )
        lines = clip_axes(road, self.start, self.end)
        self.assertCountEqual(
            [list(line.coords) for line in lines],
            [[(0, 0), (20, 0), (40, 3), (60, 0), (100, 0)], [(0, -10), (100, -10)]],
        )

    def test_never_connects_disjoint_axes_or_a_single_crossing(self):
        disjoint = self.lines([[(-10, 0), (50, 0)], [(50, 5), (110, 5)]])
        self.assertEqual(clip_axes(disjoint, self.start, self.end), [])
        road = self.lines([[(-10, 0), (110, 0)]])
        self.assertEqual(clip_axes(road, self.start, self.start), [])
        connector = self.lines([[(12, -20), (12, 20)]])
        self.assertEqual(clip_axes(road, self.start, connector), [])

    def test_uses_inside_boundaries_of_divided_cross_streets(self):
        road = self.lines([[(-10, 0), (110, 0)]])
        start = self.lines([[(0, -20), (0, 20)], [(12, -20), (12, 20)]])
        end = self.lines([[(90, -20), (90, 20)], [(100, -20), (100, 20)]])
        axes = clip_axes(road, start, end)
        self.assertEqual(len(axes), 1)
        self.assertEqual(list(axes[0].coords), [(12, 0), (90, 0)])
