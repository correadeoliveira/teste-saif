from __future__ import annotations

import json
from hashlib import sha256
from pathlib import Path
import importlib.util


def load_ingest():
    path = Path(__file__).resolve().parents[1] / "scripts" / "ingest_device_export.py"
    spec = importlib.util.spec_from_file_location("ingest_device_export", path)
    mod = importlib.util.module_from_spec(spec)
    assert spec and spec.loader
    spec.loader.exec_module(mod)
    return mod


def test_ingest_roundtrip(tmp_path: Path):
    src = tmp_path / "incoming"
    dst = tmp_path / "raw"
    sub = src / "drop"
    sub.mkdir(parents=True)
    jsonl = sub / "abc.jsonl"
    jsonl.write_text('{"t":1,"ax":0,"ay":0,"az":9.8,"gx":0,"gy":0,"gz":0}\n')
    (sub / "abc.meta.json").write_text(
        json.dumps({"session_id": "abc", "subject_id": "u1", "label": "genuine"})
    )
    mod = load_ingest()
    assert mod.ingest(src, dst) == 0
    copied = dst / "u1" / "abc.jsonl"
    assert copied.exists()
    line = copied.read_text().strip()
    json.loads(line)
    assert (dst / "u1" / "abc.meta.json").exists()


def test_ingest_is_idempotent_validates_payload_and_keeps_first_published_session(tmp_path: Path):
    src, dst = tmp_path / "incoming", tmp_path / "raw"
    src.mkdir()
    session = src / "capture.jsonl"
    valid = b'{"t":0,"ax":0,"ay":0,"az":1,"gx":0,"gy":0,"gz":0}\n'
    session.write_bytes(valid)
    manifest = src / "capture.meta.json"
    manifest.write_text(
        json.dumps(
            {
                "session_id": "capture",
                "subject_id": "local-user",
                "n_samples": 1,
                "label": "genuine",
                "path_jsonl": "file:///temporary/private/path",
            }
        )
    )
    mod = load_ingest()
    options = {
        "subject_id": "study-01",
        "legacy_acceleration_unit": "g",
        "label": "impostor",
        "motion_context": "walking",
        "motion_label": "normal_reviewed",
    }
    assert mod.ingest(src, dst, **options) == 0
    assert mod.ingest(src, dst, **options) == 0
    target = dst / "study-01" / "capture.meta.json"
    published = json.loads(target.read_text())
    assert published["subject_id"] == "study-01"
    assert published["label"] == "impostor" and published["label_source"] == "operator"
    assert published["motion_context"] == "walking"
    assert published["motion_label"] == "normal_reviewed"
    assert published["payload_sha256"] == sha256(valid).hexdigest()
    assert published["ingested_quality"]["accel_magnitude_p50_m_s2"] == 9.80665
    assert "path_jsonl" not in published
    session.write_bytes(valid.replace(b'"az":1', b'"az":2'))
    assert mod.ingest(src, dst, **options) == 1
    assert (dst / "study-01" / "capture.jsonl").read_bytes() == valid
    assert json.loads(target.read_text()) == published


def test_ingest_refuses_corrupt_pairs_and_keeps_processing(tmp_path: Path):
    src, dst = tmp_path / "incoming", tmp_path / "raw"
    src.mkdir()
    line = '{"t":0,"ax":0,"ay":0,"az":1,"gx":0,"gy":0,"gz":0}\n'
    (src / "count.jsonl").write_text(line)
    (src / "count.meta.json").write_text(json.dumps({"n_samples": 2, "subject_id": "u1"}))
    (src / "path.jsonl").write_text(line)
    (src / "path.meta.json").write_text(json.dumps({"subject_id": "../invalid"}))
    (src / "unlabeled.jsonl").write_text(line)
    mod = load_ingest()
    assert mod.ingest(src, dst) == 1
    assert [p.name for p in dst.rglob("*.jsonl")] == ["unlabeled.jsonl"]
    assert json.loads((dst / "unknown" / "unlabeled.meta.json").read_text())["label"] == "unlabeled"
