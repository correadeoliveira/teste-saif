from __future__ import annotations

import json
from pathlib import Path

import numpy as np
import pandas as pd
import pytest

from behavior_pipeline.config import STANDARD_GRAVITY
from behavior_pipeline.features import window_frames
from behavior_pipeline.generate import generate_session, write_session
from behavior_pipeline.io import read_capture
from behavior_pipeline.preprocess import audit_captures, build_windows, capture_windows
from behavior_pipeline.quality import summarize_capture


def session_frame(times: list[int], **columns) -> pd.DataFrame:
    return pd.DataFrame(
        {
            "t": times,
            "ax": 0.0,
            "ay": 0.0,
            "az": STANDARD_GRAVITY,
            "gx": 1.0,
            "gy": 0.0,
            "gz": 0.0,
            "clock": "sensor",
            "gyro_age_ms": 0.0,
            **columns,
        }
    )


def device_meta(session_id: str, subject_id: str, count: int) -> dict:
    return {
        "session_id": session_id,
        "subject_id": subject_id,
        "label": "genuine",
        "schema_version": 2,
        "n_samples": count,
        "sample_rate_target_hz": 50,
        "capture": {
            "source": "device",
            "timestamp_unit": "ms",
            "acceleration_unit": "m/s2",
            "angular_velocity_unit": "rad/s",
        },
    }


def test_signal_summary_reports_clock_gyro_and_motion_quality():
    data = session_frame(
        [0, 20, 20, 200, 190, 210],
        seq=[0, 1, 2, 4, 5, 6],
        delivery_ms=[0, 20, 40, 60, 80, 100],
        gyro_age_ms=[10.0] * 4 + [None, None],
    )
    stats = summarize_capture(data)
    assert stats["gap_count"] == 1
    assert stats["max_gap_ms"] == 180
    assert stats["duplicate_timestamps"] == 1
    assert stats["out_of_order_timestamps"] == 1
    assert stats["sequence_gaps"] == 1
    assert stats["gyro_coverage"] == pytest.approx(4 / 6)
    assert stats["gyro_age_p95_ms"] == 10
    assert stats["dynamic_accel_rms_m_s2"] == pytest.approx(0)
    assert stats["gyro_magnitude_rms_rad_s"] == 1


def test_windows_do_not_cross_outages_or_infer_from_sparse_signal():
    before = session_frame(list(range(0, 2000, 20)))
    after = session_frame(list(range(5000, 7000, 20)), gyro_age_ms=np.nan)
    combined = pd.concat([before, after], ignore_index=True)
    assert [f["t"].iloc[0] for f in window_frames(combined)] == [0, 5000]
    usable = window_frames(combined, require_gyro=True)
    assert len(usable) == 1 and usable[0].attrs["observed_samples"] == 100
    assert window_frames(before.assign(t=before["t"] * 2)) == []
    before.loc[50:, "clock"] = "monotonic"
    assert window_frames(before) == []


def test_legacy_native_units_convert_and_unknown_units_are_visible():
    data = session_frame(list(range(0, 2000, 20)), az=1).drop(columns=["clock", "gyro_age_ms"])
    frames, outcome = capture_windows(data, {"label": "genuine", "platform": "ios@26"}, True)
    assert outcome == "usable"
    assert frames[0]["az"].mean() == pytest.approx(STANDARD_GRAVITY)
    assert capture_windows(data, {"label": "genuine"}, True) == ([], "unknown_acceleration_unit")


def test_audit_explains_missing_gyro_and_duplicate_payload_without_subject_ids(tmp_path: Path):
    times = list(range(0, 2000, 20))
    data = session_frame(times, delivery_ms=times, seq=range(100))
    write_session(tmp_path, data, device_meta("device-a", "subject-a", 100))
    write_session(tmp_path, data, device_meta("device-b", "subject-b", 100))
    write_session(
        tmp_path, data.assign(gyro_age_ms=None), device_meta("device-c", "subject-c", 100)
    )
    demo, demo_meta = generate_session("demo", "demo", "genuine")
    write_session(tmp_path, demo, demo_meta)
    audit = audit_captures(tmp_path, by_subject=True)
    assert audit["eligibility"] == {"other_mode": 1, "usable": 2, "insufficient_gyro": 1}
    assert audit["candidate_windows"] == 2 and audit["duplicate_payloads"] == 1
    assert audit["observed_hz_p50"] == 50
    assert "subject-a" not in json.dumps(audit)
    with pytest.raises(ValueError, match="mesmo JSONL"):
        build_windows(tmp_path, by_subject=True)


def test_v2_rejects_inconsistent_sequence_units_and_hash():
    df = session_frame([0, 20], seq=[0, 0], delivery_ms=[0, 20])
    payload = df.to_json(orient="records", lines=True).encode()
    meta = device_meta("example", "participant", 2)
    with pytest.raises(ValueError, match="Sequência"):
        read_capture(payload, meta)
    with pytest.raises(ValueError, match="SHA-256"):
        read_capture(payload, {**meta, "payload_sha256": "0" * 64})
    with pytest.raises(ValueError, match="Contagem"):
        read_capture(payload, {**meta, "n_samples": 3})
    meta["capture"]["acceleration_unit"] = "g"
    with pytest.raises(ValueError, match="unidade"):
        read_capture(payload, meta)
