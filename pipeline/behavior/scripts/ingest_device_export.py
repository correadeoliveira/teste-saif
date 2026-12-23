#!/usr/bin/env python3
"""Copia JSONL+meta exportados do device para data/behavior/raw/{subject_id}/."""

from __future__ import annotations

import argparse
import json
import os
import re
import sys
import tempfile
from hashlib import sha256
from pathlib import Path

from behavior_pipeline.config import (
    LABEL_NEGATIVE,
    LABEL_POSITIVE,
    MOTION_CONTEXTS,
    MOTION_LABELS,
    TARGET_HZ,
)
from behavior_pipeline.io import load_meta, read_capture
from behavior_pipeline.quality import acceleration_unit, summarize_capture

ROOT = Path(__file__).resolve().parents[3]
DEFAULT_SRC = ROOT / "data" / "behavior" / "incoming"
DEFAULT_DST = ROOT / "data" / "behavior" / "raw"
CAPTURE_ID = re.compile(r"[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}\Z")


def _publish_if_absent(path: Path, payload: bytes) -> bool:
    with tempfile.NamedTemporaryFile(dir=path.parent, delete=False) as staged:
        temporary = Path(staged.name)
        try:
            staged.write(payload)
            staged.close()
            os.link(temporary, path)
            return True
        except FileExistsError:
            return False
        finally:
            temporary.unlink(missing_ok=True)


def _ingest_capture(
    jsonl: Path,
    dst: Path,
    *,
    subject_id: str | None,
    legacy_acceleration_unit: str | None,
    label: str | None,
    motion_context: str | None,
    motion_label: str | None,
) -> bool:
    sid = jsonl.stem
    meta_path = jsonl.with_name(f"{sid}.meta.json")
    meta = (
        load_meta(meta_path)
        if meta_path.exists()
        else {
            "session_id": sid,
            "subject_id": "unknown",
            "activity": "imported",
            "label": "unlabeled",
        }
    )
    subject = subject_id if subject_id is not None else meta.get("subject_id", "unknown")
    if not isinstance(subject, str) or not CAPTURE_ID.fullmatch(subject):
        raise ValueError("Pseudônimo de participante inválido.")
    if not CAPTURE_ID.fullmatch(sid) or meta.get("session_id", sid) != sid:
        raise ValueError("ID de sessão precisa coincidir com o nome do JSONL.")
    if label is not None:
        if subject in ("unknown", "local-user"):
            raise ValueError("Forneça --subject-id para rotular a sessão deste participante.")
        meta.update(label=label, label_source="operator")
    if motion_context is not None:
        meta["motion_context"] = motion_context
    if motion_label is not None:
        meta["motion_label"] = motion_label
    if meta.get("label", "unlabeled") not in (LABEL_POSITIVE, LABEL_NEGATIVE, "unlabeled"):
        raise ValueError("Rótulo IMU desconhecido.")
    if "motion_context" in meta and meta["motion_context"] not in MOTION_CONTEXTS:
        raise ValueError("Contexto de movimento desconhecido.")
    if "motion_label" in meta and meta["motion_label"] not in MOTION_LABELS:
        raise ValueError("Rótulo de movimento desconhecido.")

    payload = jsonl.read_bytes()
    data = read_capture(payload, meta)
    target = meta.get("sample_rate_target_hz", TARGET_HZ)
    if type(target) not in (int, float) or not 0 < target <= 1000:
        target = TARGET_HZ
    if legacy_acceleration_unit and meta.get("schema_version", 1) == 1:
        meta["legacy_acceleration_unit"] = legacy_acceleration_unit
    meta.update(
        subject_id=subject,
        session_id=sid,
        n_samples=len(data),
        payload_sha256=sha256(payload).hexdigest(),
        ingested_quality=summarize_capture(data, target, acceleration_unit(meta)),
    )
    meta.pop("path_jsonl", None)
    meta.pop("path_meta", None)

    dest_dir = (dst / subject).resolve()
    if dest_dir.parent != dst:
        raise ValueError("Pasta de destino inválida para o pseudônimo.")
    dest_dir.mkdir(parents=True, exist_ok=True)
    dest_jsonl = dest_dir / jsonl.name
    dest_meta = dest_dir / meta_path.name
    _publish_if_absent(dest_jsonl, payload)
    if dest_jsonl.read_bytes() != payload:
        raise ValueError("Já existe JSONL diferente com o mesmo ID de sessão.")
    metadata = (json.dumps(meta, ensure_ascii=False, indent=2, allow_nan=False) + "\n").encode()
    inserted = _publish_if_absent(dest_meta, metadata)
    published = load_meta(dest_meta)
    for key in (
        "label",
        "label_source",
        "motion_context",
        "motion_label",
        "schema_version",
        "payload_sha256",
    ):
        if key in published and published[key] != meta.get(key):
            raise ValueError("Metadados conflitantes para o ID de sessão existente.")
    if motion_context and published.get("motion_context") != motion_context:
        raise ValueError("Sessão já importada sem o contexto indicado.")
    if motion_label and published.get("motion_label") != motion_label:
        raise ValueError("Sessão já importada sem o rótulo de movimento indicado.")
    unit = meta.get("legacy_acceleration_unit")
    if unit and published.get("legacy_acceleration_unit") != unit:
        raise ValueError("Sessão já importada sem a unidade legada indicada.")
    return inserted


def ingest(
    src: Path,
    dst: Path,
    *,
    subject_id: str | None = None,
    legacy_acceleration_unit: str | None = None,
    label: str | None = None,
    motion_context: str | None = None,
    motion_label: str | None = None,
) -> int:
    src = src.resolve()
    dst = dst.resolve()
    if not src.exists():
        print(f"incoming vazio: {src} (adicione .jsonl e .meta.json)", file=sys.stderr)
        dst.mkdir(parents=True, exist_ok=True)
        return 0
    copied = unchanged = rejected = 0
    for jsonl in sorted(src.rglob("*.jsonl")):
        try:
            inserted = _ingest_capture(
                jsonl,
                dst,
                subject_id=subject_id,
                legacy_acceleration_unit=legacy_acceleration_unit,
                label=label,
                motion_context=motion_context,
                motion_label=motion_label,
            )
        except (OSError, ValueError) as exc:
            rejected += 1
            print(f"{jsonl.name}: {exc}", file=sys.stderr)
            continue
        copied += int(inserted)
        unchanged += int(not inserted)
    report = {"event": "imu_ingest", "copied": copied, "unchanged": unchanged, "rejected": rejected}
    print(json.dumps(report))
    return int(rejected > 0)


def main() -> int:
    p = argparse.ArgumentParser()
    p.add_argument("--src", type=Path, default=DEFAULT_SRC)
    p.add_argument("--dst", type=Path, default=DEFAULT_DST)
    p.add_argument("--subject-id", help="Pseudônimo consistente para exportações da mesma pessoa.")
    p.add_argument("--legacy-acceleration-unit", choices=("g", "m/s2"))
    p.add_argument("--label", choices=(LABEL_POSITIVE, LABEL_NEGATIVE))
    p.add_argument("--motion-context", choices=MOTION_CONTEXTS)
    p.add_argument("--motion-label", choices=MOTION_LABELS)
    args = p.parse_args()
    return ingest(
        args.src,
        args.dst,
        subject_id=args.subject_id,
        legacy_acceleration_unit=args.legacy_acceleration_unit,
        label=args.label,
        motion_context=args.motion_context,
        motion_label=args.motion_label,
    )


if __name__ == "__main__":
    raise SystemExit(main())
