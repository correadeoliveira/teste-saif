"""Geração de artefatos de heatmap."""

from __future__ import annotations

import json

import numpy as np
import pandas as pd
import pytest

from saifen_pipeline import config, exporter, spatial
from saifen_pipeline.cli import _build_model, _build_parser
from saifen_pipeline.heatmap import generate_artifacts
from saifen_pipeline.kde import KDEGrid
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


def test_kde_covers_sparse_regions_without_counting_rendered_points_as_incidents(tmp_path):
    # Mais de 10 mil BOs no centro. Uma amostra aleatória de treino perderia
    # localidades com um único BO, antes mesmo da amostragem para a tela.
    center = (-23.5505, -46.6333)
    outskirts = [(-23.827, -46.727), (-23.539, -46.455), (-23.449, -46.689), (-23.573, -46.709)]
    records = [center] * 10_050 + outskirts
    df = pd.DataFrame(records, columns=["lat", "lng"])
    df.attrs["municipality_ibge"] = config.SP_IBGE
    model = _build_model(_build_parser().parse_args(["update"]))
    model.fit(df)
    generate_artifacts(
        df, model, output_dir=tmp_path, sample_max=5, write_crimes=False, min_density=0
    )
    data = json.loads((tmp_path / "heatmap_points.json").read_text())
    assert data["count"] == 5
    assert data["meta"]["incident_count"] == len(records)
    assert data["meta"]["municipality_ibge"] == "3550308"
    assert data["meta"]["weight"] == "relative_kde"
    weights = {(lat, lng): w for lat, lng, w in data["points"]}
    assert weights[center] == 1
    assert all(0 < weights[point] < 1 for point in outskirts)
    grid = json.loads((tmp_path / "heatmap_grid.geojson").read_text())
    centers = np.array(
        [feature["geometry"]["coordinates"][0][:-1] for feature in grid["features"]]
    ).mean(axis=1)
    assert len(centers) < config.KDE_GRID_SIZE**2
    assert spatial.in_capital(*centers.T).all()


def test_display_budget_retains_one_point_per_occupied_cell_before_repeats():
    dense = [(-23.5501 - i / 100_000, -46.6333) for i in range(60)]
    remote = [(-23.827, -46.727), (-23.539, -46.455), (-23.449, -46.689), (-23.573, -46.709)]
    df = pd.DataFrame(dense + remote, columns=["lat", "lng"])
    model = get_model("kde", bandwidth_m=250).fit(df)
    cells = set(spatial.assign_cells(df)["cell_id"])
    points = model.to_heatmap_points(sample_max=len(cells))
    assert {spatial.cell_id(lat, lng) for lat, lng, _ in points} == cells
    assert points == model.to_heatmap_points(sample_max=len(cells))


def test_point_and_grid_weights_use_one_peak_independent_of_resolution_and_budget():
    df = _points()
    model = get_model("kde", bandwidth_m=250).fit(df)
    peak = model.score_centroids(df["lat"].to_numpy(), df["lng"].to_numpy()).max()
    for budget in (1, 2, 3):
        lat, lng, weights = np.asarray(model.to_heatmap_points(sample_max=budget)).T
        assert weights == pytest.approx(model.score_centroids(lat, lng) / peak)
    for size in (8, 24):
        grid = model.predict_grid(bbox=(-46.68, -23.62, -46.60, -23.52), grid_size=size)
        xx, yy = np.meshgrid(grid.xi, grid.yi)
        expected = model.score_centroids(yy.ravel(), xx.ravel()) / peak
        assert grid.zi.ravel() == pytest.approx(np.clip(expected, 0, 1), abs=1e-7)
        assert grid.support_radius_m == 1250
        assert grid.normalization_peak == peak


def test_compact_grid_keeps_rounding_support_and_municipal_mask_distinct(tmp_path):
    frame = pd.DataFrame({"lat": [-23.55], "lng": [-46.63]})
    grid = KDEGrid(
        xi=np.array([-46.63, -46.625, -46.62]),
        yi=np.array([-23.55, -23.54]),
        zi=np.array([[0.8, 1e-8, 0], [0.002, 0.13, 0.01]]),
        bbox=(-46.6325, -23.555, -46.6175, -23.535),
        bandwidth=250,
        n_points=1,
    )
    mask = np.array([[True, True, True], [True, True, False]])
    path = exporter.write_compact_grid(grid, frame, tmp_path / "grid.json", {}, mask)
    data = json.loads(path.read_text())
    assert (data["width"], data["height"]) == (3, 2)
    assert data["values"] == [800000, 0, -1, 2000, 130000, -2]
    assert data["nearest_m"][0] == 0
    assert 500 < data["nearest_m"][1] < 520
    assert data["nearest_m"][3] == 1114
    assert data["nearest_m"][-1] == -2
