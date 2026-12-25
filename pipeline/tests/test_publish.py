"""Publish the real CLI output from a small workbook in an isolated workspace."""

from __future__ import annotations

import json
import shutil
import sys
from pathlib import Path
from types import SimpleNamespace

import pytest

from saifen_pipeline import config, publish
from saifen_pipeline.cli import main
from saifen_pipeline.integrations import supabase
from tests.conftest import write_celulares_xlsx


@pytest.fixture
def workspace(tmp_path, monkeypatch):
    raw = tmp_path / "data/raw"
    shared = tmp_path / "shared"
    shutil.copytree(config.ROOT_DIR / "shared/schema", shared / "schema")
    paths = {
        "ROOT_DIR": tmp_path,
        "RAW_DIR": raw,
        "PROCESSED_DIR": tmp_path / "data/processed",
        "FEATURES_DIR": tmp_path / "data/features",
        "OUTPUT_DIR": shared,
        "HEATMAP_DIR": shared / "heatmaps",
        "RUNS_DIR": shared / "runs",
        "MANIFEST_PATH": raw / "manifest.json",
        "CURRENT_RUN_PATH": shared / "current_run.json",
    }
    for key, value in paths.items():
        monkeypatch.setattr(config, key, value)
    rows = [
        {
            "LATITUDE": -23.60 + i * 0.003,
            "LONGITUDE": -46.63 + (i % 3) * 0.006,
            "DATA_OCORRENCIA_BO": f"2026-{month:02d}-10",
            "CIDADE": "S.PAULO",
            "DESCR_PERIODO": "Tarde",
            "RUBRICA": "Furto",
            "NUM_BO": f"{month}-{i}",
            "VERSAO": 1,
            "ANO_BO": 2026,
        }
        for month in range(1, 5)
        for i in range(10)
    ]
    write_celulares_xlsx(raw / "CelularesSubtraidos_2026.xlsx", rows=rows)
    return shared


def update(*args: str):
    return main(["update", "--grid-size", "12", "--sample-max", "20", *args])


def manifest():
    return json.loads(config.CURRENT_RUN_PATH.read_text())


def test_update_skip_repairs_missing_file_and_removes_stale_slices(workspace):
    assert update() == 0
    first = manifest()
    points = workspace / "heatmaps/heatmap_points.json"
    slice_path = workspace / "heatmaps/heatmap_points__furto__tarde.json"
    assert points.is_file() and slice_path.is_file()
    assert update() == 0
    assert manifest() == first

    points.unlink()
    assert update() == 0
    repaired = manifest()
    assert repaired["run_id"] != first["run_id"]
    assert repaired["fingerprint"] == first["fingerprint"]
    assert points.is_file()

    assert update("--no-per-period") == 0
    assert not slice_path.exists()
    assert manifest()["fingerprint"] != repaired["fingerprint"]
    assert publish.current_fingerprint() == manifest()["fingerprint"]


def test_failed_publication_restores_previous_files(workspace, monkeypatch):
    assert update() == 0
    before = manifest()
    inventory = {name: (workspace / name).read_bytes() for name in before["artifacts"]}
    real_copy = publish._atomic_copy

    def fail_when_setting_pointer(source: Path, dest: Path):
        if dest == config.CURRENT_RUN_PATH and source.parent.name != ".publish-pending":
            raise OSError("simulated write error")
        real_copy(source, dest)

    monkeypatch.setattr(publish, "_atomic_copy", fail_when_setting_pointer)
    assert update("--no-per-type") == 1
    assert manifest() == before
    assert inventory == {name: (workspace / name).read_bytes() for name in inventory}
    assert publish.current_fingerprint() == before["fingerprint"]
    assert not (config.RUNS_DIR / ".publish-pending").exists()


def test_update_repairs_malformed_manifest_with_intact_artifacts(workspace):
    assert update() == 0
    before = manifest()
    incomplete = {key: value for key, value in before.items() if key != "run_id"}
    config.CURRENT_RUN_PATH.write_text(json.dumps(incomplete), encoding="utf-8")

    assert update() == 0
    repaired = manifest()
    assert repaired["run_id"] != before["run_id"]
    assert repaired["fingerprint"] == before["fingerprint"]


def test_restart_recovers_an_interrupted_publication(workspace, monkeypatch):
    assert update() == 0
    before = manifest()
    real_copy = publish._atomic_copy

    def interrupt_commit(source, dest):
        if dest == config.CURRENT_RUN_PATH:
            raise KeyboardInterrupt
        real_copy(source, dest)

    with monkeypatch.context() as patch:
        patch.setattr(publish, "_atomic_copy", interrupt_commit)
        with pytest.raises(KeyboardInterrupt):
            update("--no-per-type")
    assert (config.RUNS_DIR / ".publish-pending").is_dir()
    assert update() == 0
    assert manifest() == before
    assert publish.current_fingerprint() == before["fingerprint"]


def test_point_budget_changes_the_published_run_without_changing_the_fit(workspace):
    assert update("--point-max", "5") == 0
    first = manifest()
    path = workspace / "heatmaps/heatmap_points.json"
    points = json.loads(path.read_text())
    assert points["count"] == 5
    assert points["meta"]["sample_max"] == 20
    assert points["meta"]["incident_count"] == 40
    grid_path = workspace / publish.COMPACT_GRID
    grid = json.loads(grid_path.read_text())

    assert update("--point-max", "8") == 0
    points = json.loads(path.read_text())
    assert points["count"] == 8
    assert points["meta"]["incident_count"] == 40
    assert manifest()["fingerprint"] != first["fingerprint"]
    second = json.loads(grid_path.read_text())
    assert second["values"] == grid["values"]
    assert second["nearest_m"] == grid["nearest_m"]


def test_compact_grid_fails_closed_on_mixed_source_dimensions_or_coverage(workspace):
    assert update() == 0
    grid = json.loads((workspace / publish.COMPACT_GRID).read_text())
    summary = json.loads((workspace / "summary.json").read_text())
    sha = manifest()["source_sha256"]
    with pytest.raises(ValueError, match="fonte"):
        publish.validate_compact_grid(grid, summary, "0" * 64)
    with pytest.raises(ValueError, match="Dimensões"):
        publish.validate_compact_grid({**grid, "values": grid["values"][:-1]}, summary, sha)
    with pytest.raises(ValueError, match="Máscaras"):
        publish.validate_compact_grid(
            {**grid, "nearest_m": [0] * len(grid["values"])}, summary, sha
        )
    grid["values"][0] = grid["scale"] + 1
    with pytest.raises(ValueError, match="inválida"):
        publish.validate_compact_grid(grid, summary, sha)


def test_compact_grid_and_general_slice_require_the_same_fit(workspace):
    assert update() == 0
    info = manifest()
    path = workspace / "heatmaps/heatmap_points.json"
    points = json.loads(path.read_text())
    assert points["meta"]["source_sha256"] == info["source_sha256"]
    points["meta"]["bandwidth_m"] = 500
    path.write_text(json.dumps(points))
    with pytest.raises(ValueError, match="incompatível"):
        publish._validate(workspace, set(info["artifacts"]), info)


def test_remote_publication_uses_complete_validated_snapshot(workspace, monkeypatch):
    assert update("--grid-size", "100") == 0
    calls = []

    def rpc(name, params):
        calls.append((name, params))
        if name == "publish_ssp":
            expected = calls[0][1]
            data = {
                "run_id": expected["p_run_id"],
                "crimes": expected["p_crime_count"],
                "cells": expected["p_cell_count"],
            }
        else:
            data = "publication-id"
        return SimpleNamespace(execute=lambda: SimpleNamespace(data=data))

    monkeypatch.setattr(supabase, "get_client", lambda: SimpleNamespace(rpc=rpc))
    monkeypatch.setattr(supabase, "CHUNK_SIZE", 7)
    monkeypatch.setattr(sys, "argv", ["saifen-supabase", "--truncate"])
    assert supabase.main() == 0
    assert calls[0][0] == "begin_ssp_publication"
    assert calls[-1] == ("publish_ssp", {"p_publication_id": "publication-id"})
    batches = [args for name, args in calls if name == "stage_ssp_batch"]
    crimes = [batch for batch in batches if batch["p_kind"] == "crimes"]
    grid = [batch for batch in batches if batch["p_kind"] == "grid"]
    assert [batch["p_offset"] for batch in crimes] == list(range(0, 40, 7))
    assert all(row["bo_number"] for batch in crimes for row in batch["p_rows"])
    assert grid[0]["p_rows"][0]["cell"].startswith("SRID=4326;POLYGON(")

    calls.clear()
    monkeypatch.setattr(sys, "argv", ["saifen-supabase", "--grid-only"])
    assert supabase.main() == 0
    assert calls[0][1]["p_crime_count"] is None
    assert all(args["p_kind"] == "grid" for name, args in calls if name == "stage_ssp_batch")

    calls.clear()
    (workspace / "summary.json").write_text("{}")
    assert supabase.main() == 1
    assert not calls


def test_remote_publication_stops_at_failed_batch_and_keeps_credentials_private(
    workspace, monkeypatch, capsys
):
    assert update() == 0
    calls = []

    def rpc(name, params):
        calls.append(name)
        if name == "stage_ssp_batch":
            raise RuntimeError("secret-service-key")
        return SimpleNamespace(execute=lambda: SimpleNamespace(data="publication-id"))

    monkeypatch.setattr(supabase, "get_client", lambda: SimpleNamespace(rpc=rpc))
    monkeypatch.setattr(sys, "argv", ["saifen-supabase", "--crimes-only"])
    assert supabase.main() == 1
    assert calls == ["begin_ssp_publication", "stage_ssp_batch"]
    assert "secret-service-key" not in capsys.readouterr().err
