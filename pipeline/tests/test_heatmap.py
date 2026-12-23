"""Geração de artefatos de heatmap."""

from __future__ import annotations

import numpy as np
import pandas as pd
import pytest

from saifen_pipeline import config, exporter
from saifen_pipeline.heatmap import generate_artifacts
from saifen_pipeline.models import get_model
from tests.test_models import _points


def test_generate_artifacts_writes_points(tmp_path, monkeypatch):
    monkeypatch.setattr(config, "HEATMAP_DIR", tmp_path)
    df = _points()
    extra = _points().assign(
        crime_type="furto",
        lat=lambda d: d["lat"] + 0.01,
    )
    df = pd.concat([df, extra], ignore_index=True)
    model = get_model("baseline")
    model.fit(df)
    paths = generate_artifacts(df, model, write_grid=True, write_crimes=False, sample_max=20)
    names = {p.name for p in paths}
    assert "heatmap_points.json" in names
    assert (tmp_path / "heatmap_points.json").exists()
    assert (tmp_path / "heatmap_points__furto.json").exists()


def test_grid_polygons_are_centered_on_scores_and_cover_only_bbox():
    model = get_model("kde", bandwidth_m=250)
    model.fit(_points())
    bbox = (-46.68, -23.62, -46.60, -23.52)
    grid = model.predict_grid(bbox=bbox, grid_size=4)
    output = exporter.grid_to_geojson(grid, min_density=0)
    assert len(output["features"]) == 16
    vertices = []
    for index, feature in enumerate(output["features"]):
        ring = np.array(feature["geometry"]["coordinates"][0])
        vertices.extend(ring)
        i, j = divmod(index, 4)
        assert ring[:-1].mean(axis=0) == pytest.approx([grid.xi[j], grid.yi[i]], abs=1e-10)
    assert np.min(vertices, axis=0).tolist() == list(bbox[:2])
    assert np.max(vertices, axis=0).tolist() == list(bbox[2:])
