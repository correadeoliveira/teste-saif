from __future__ import annotations

import json
from pathlib import Path

import pytest

from behavior_pipeline import config
from behavior_pipeline.cli import build_parser, cmd_train_motion
from behavior_pipeline.generate import generate_session, write_session
from behavior_pipeline.motion import motion_parity_fixture, train_motion


def _device_session(path: Path, participant: int, context: str, variant: str) -> None:
    session = f"{participant}-{context}-{variant}"
    seed = 100 * participant + (1 if context == "walking" else 0)
    df, meta = generate_session(session, f"p{participant:02}", "genuine", seed=seed)
    if variant == "short":
        df = df.iloc[:50].copy()
    if variant == "empty":
        df = df.iloc[:0].copy()
    if variant == "atypical":
        df["az"] *= 1.5
    if context == "stationary":
        df["ax"] *= 0.1
    meta.update(
        {
            "platform": "ios@27" if participant % 2 else "android@35",
            "activity": "sensor_test",
            "label": "unlabeled",
            "n_samples": len(df),
            "motion_label": "atypical" if variant == "atypical" else "normal_presumed",
            "motion_context": context,
        }
    )
    meta["capture"]["source"] = "device"
    write_session(path, df.assign(clock="sensor", delivery_ms=df["t"]), meta)


def test_demo_motion_pipeline_is_reproducible_and_labels_source(tmp_path: Path):
    model, metrics = train_motion(tmp_path, demo=True)
    assert train_motion(tmp_path, demo=True) == (model, metrics)
    assert model["evaluation_mode"] == "synthetic_demo"
    assert set(model["contexts"]) == {"stationary", "walking"}
    assert metrics["test"]["normal_alert_rate"] == 0
    assert metrics["test"]["outcomes"]["atypical_atypical"] == 4
    parity = motion_parity_fixture(model)
    assert parity["source"] == "synthetic"
    assert parity["result"]["status"] == "expected"
    assert parity["result"]["context"] == "walking"
    assert parity["variants"]["accelerometer_only"]["status"] == "expected"
    assert parity["variants"]["rotation"]["status"] == "atypical"
    assert parity["variants"]["zero"] == {"status": "insufficient_signal", "n_windows": 0}
    assert metrics["test"]["by_platform"]["synthetic"]["atypical_detection_rate"] == 1
    assert metrics["contexts_without_scored_test"] == []


def test_device_training_uses_normal_motion_labels_only_and_measures_abstention(tmp_path: Path):
    for person in range(6):
        for context in ("walking", "stationary"):
            _device_session(tmp_path, person, context, "regular")
        _device_session(tmp_path, person, "walking", "short")
    model, metrics = train_motion(tmp_path)
    assert model["evaluation_mode"] == "normal_device_use"
    assert metrics["participants"] == {"train": 4, "validation": 1, "test": 1}
    assert metrics["test"]["normal_attempts"] == 3
    assert metrics["test"]["normal_scored"] == 2
    assert metrics["test"]["normal_insufficient_rate"] == pytest.approx(1 / 3)
    assert metrics["test"]["by_context"]["walking"]["normal_attempts"] == 2
    for person in range(6):
        _device_session(tmp_path, person, "walking", "atypical")
    updated, report = train_motion(tmp_path)
    assert updated == model
    assert report["test"]["outcomes"]["atypical_atypical"] == 1


def test_real_mode_refuses_to_fit_on_synthetic_data(tmp_path: Path):
    df, meta = generate_session("exercise", "p01", "genuine")
    meta.update(motion_label="normal_presumed", motion_context="walking")
    write_session(tmp_path, df, meta)
    with pytest.raises(ValueError, match="três participantes"):
        train_motion(tmp_path)


def test_empty_captures_do_not_conflict_or_add_participants(tmp_path: Path):
    for person in range(3):
        _device_session(tmp_path, person, "walking", "regular")
    baseline, metrics = train_motion(tmp_path)
    for person in (3, 4):
        _device_session(tmp_path, person, "walking", "empty")
    model, report = train_motion(tmp_path)
    assert model == baseline
    assert report["participants"] == metrics["participants"]
    assert report["test"] == metrics["test"]
    assert report["exclusions"]["empty_capture"] == 2


def test_bundle_rejects_an_unscored_test_split(tmp_path: Path, monkeypatch):
    # With the fixed split seed, p00 is the held-out participant for this corpus.
    for person in range(3):
        _device_session(tmp_path, person, "walking", "short" if person == 0 else "regular")
    monkeypatch.setattr(config, "PROCESSED_DIR", tmp_path / "processed")
    for attr in ("MOTION_PARITY_PATH", "MOTION_MODEL_PATH", "MOBILE_MOTION_MODEL_PATH"):
        monkeypatch.setattr(config, attr, tmp_path / attr)
    args = build_parser().parse_args(["train-motion", "--raw-dir", str(tmp_path), "--bundle"])
    with pytest.raises(ValueError, match="Publicação bloqueada"):
        cmd_train_motion(args)
    report = json.loads((config.PROCESSED_DIR / "device_motion_metrics.json").read_text())
    assert report["test"]["normal_scored"] == 0
    assert report["contexts_without_scored_test"] == ["walking"]
    assert not config.MOBILE_MOTION_MODEL_PATH.exists()
    assert not config.MOTION_MODEL_PATH.exists()
    assert not config.MOTION_PARITY_PATH.exists()
