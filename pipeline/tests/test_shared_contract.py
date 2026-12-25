"""Valida artefatos versionados em shared/ contra JSON Schema (sem re-treinar)."""

from __future__ import annotations

import json
from pathlib import Path

import numpy as np
import pytest

from saifen_pipeline import config, publish, spatial

jsonschema = pytest.importorskip("jsonschema")

ROOT = Path(__file__).resolve().parents[2]
SCHEMA_DIR = ROOT / "shared" / "schema"


def _load(path: Path) -> object:
    return json.loads(path.read_text(encoding="utf-8"))


def _validator(schema_name: str):
    schema = _load(SCHEMA_DIR / schema_name)
    return jsonschema.Draft202012Validator(schema)


def test_current_run_matches_schema():
    payload = _load(ROOT / "shared" / "current_run.json")
    _validator("current_run.schema.json").validate(payload)
    assert payload["model"] == "kde"
    assert publish.current_fingerprint() == payload["fingerprint"]


def test_heatmap_points_matches_schema():
    payload = _load(ROOT / "shared" / "heatmaps" / "heatmap_points.json")
    _validator("heatmap_points.schema.json").validate(payload)
    assert payload["count"] == len(payload["points"])
    assert payload["meta"]["crime_type"] == "all"


def test_offline_grid_preserves_unthresholded_density_and_local_coverage():
    inventory = _load(ROOT / "shared/current_run.json")
    assert publish.COMPACT_GRID in inventory["artifacts"]
    grid = _load(ROOT / "shared" / publish.COMPACT_GRID)
    summary = _load(ROOT / "shared/summary.json")
    publish.validate_compact_grid(grid, summary, inventory["source_sha256"])
    points = _load(ROOT / "shared/heatmaps/heatmap_points.json")
    for key in (
        "source_sha256",
        "version",
        "incident_count",
        "normalization",
        "name",
        "bandwidth_m",
    ):
        assert grid["meta"][key] == points["meta"][key]
    values, nearest = np.array(grid["values"]), np.array(grid["nearest_m"])
    area = values != grid["outside"]
    assert grid["meta"]["local_radius_m"] == 500
    assert np.any(area & (nearest <= 500) & (values > 0))
    assert np.any(area & (nearest > 500) & (values >= 0))
    assert np.any(area & (values == grid["nodata"]))
    assert np.any((values > 0) & (values < config.KDE_MIN_DENSITY * grid["scale"]))
    assert np.array_equal(values >= 0, area & (nearest <= grid["meta"]["support_radius_m"]))


def test_published_heatmap_covers_the_capital_and_preserves_incident_totals():
    payload = _load(ROOT / "shared/heatmaps/heatmap_points.json")
    summary = _load(ROOT / "shared/summary.json")
    assert payload["meta"]["municipality_ibge"] == summary["municipality_ibge"] == config.SP_IBGE
    assert payload["meta"]["incident_count"] == summary["total_incidents"]
    assert payload["meta"]["weight"] == "relative_kde"
    lat, lng, weights = np.asarray(payload["points"]).T
    assert spatial.in_capital(lng, lat).all()
    assert len(set(zip(lat, lng))) == payload["count"] <= config.HEATMAP_POINT_MAX
    # Só exige presença, sem criar pisos de densidade para localidades periféricas.
    for district, y, x in (
        ("Sé", -23.5505, -46.6333),
        ("Parelheiros", -23.827, -46.727),
        ("Brasilândia", -23.449, -46.689),
        ("Itaquera", -23.539, -46.455),
        ("Butantã", -23.573, -46.709),
    ):
        distance_km = np.hypot((lat - y) * 111.32, (lng - x) * 102)
        assert np.any((distance_km < 2) & (weights > 0)), district


def test_each_published_slice_matches_its_filename():
    validator = _validator("heatmap_points.schema.json")
    manifest = _load(ROOT / "shared" / "current_run.json")
    for name in manifest["artifacts"]:
        if not name.startswith("heatmaps/heatmap_points__"):
            continue
        path = ROOT / "shared" / name
        crime_type, period = (path.stem.split("__")[1:] + ["all"])[:2]
        payload = _load(path)
        validator.validate(payload)
        assert payload["meta"]["crime_type"] == crime_type
        assert payload["meta"]["period"] == period
        assert payload["meta"]["source_sha256"] == manifest["source_sha256"]
        assert payload["count"] == len(payload["points"]) > 0
        assert payload["count"] <= payload["meta"]["incident_count"]
        lat, lng, _ = np.asarray(payload["points"]).T
        assert spatial.in_capital(lng, lat).all()


def test_behavior_model_matches_schema():
    payload = _load(ROOT / "shared" / "behavior" / "model.json")
    _validator("behavior_model.schema.json").validate(payload)
    n = len(payload["feature_names"])
    assert len(payload["coef"]) == n
    assert len(payload["scaler"]["mean"]) == n
    assert len(payload["scaler"]["scale"]) == n
