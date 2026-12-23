from __future__ import annotations

from collections import Counter
from pathlib import Path

import numpy as np
import pandas as pd

from behavior_pipeline import config
from behavior_pipeline.features import extract_window_features, window_frames
from behavior_pipeline.io import iter_sessions
from behavior_pipeline.quality import (
    acceleration_unit,
    is_synthetic,
    normalize_acceleration,
    summarize_capture,
)
from behavior_pipeline.split import session_level_split, subject_level_split


def capture_windows(
    df: pd.DataFrame, meta: dict, by_subject: bool
) -> tuple[list[pd.DataFrame], str]:
    if is_synthetic(meta) == by_subject:
        return [], "other_mode"
    if meta.get("label") not in (config.LABEL_POSITIVE, config.LABEL_NEGATIVE):
        return [], "unlabeled"
    unit = acceleration_unit(meta)
    if unit is None:
        return [], "unknown_acceleration_unit"
    samples = normalize_acceleration(df, unit)
    frames = window_frames(samples, require_gyro=by_subject)
    if frames:
        return frames, "usable"
    if by_subject and "gyro_age_ms" in samples and window_frames(samples):
        return [], "insufficient_gyro"
    return [], "insufficient_signal"


def audit_captures(raw_dir: Path | None = None, *, by_subject: bool = False) -> dict:
    sources: Counter = Counter()
    contexts: Counter = Counter()
    outcomes: Counter = Counter()
    anomaly_counts: Counter = Counter()
    rates = []
    coverage = []
    jitters = []
    motion = []
    usable_hashes: Counter = Counter()
    max_gap = 0.0
    samples = usable_windows = 0
    for df, meta in iter_sessions(raw_dir or config.RAW_DIR):
        samples += len(df)
        sources["synthetic" if is_synthetic(meta) else "device_or_import"] += 1
        frames, outcome = capture_windows(df, meta, by_subject)
        outcomes[outcome] += 1
        if outcome == "other_mode":
            continue
        context = meta.get("motion_context")
        contexts[context if context in config.MOTION_CONTEXTS else "unspecified"] += 1
        usable_windows += len(frames)
        if frames:
            usable_hashes[meta["payload_sha256"]] += 1
        target = meta.get("sample_rate_target_hz", config.TARGET_HZ)
        if type(target) not in (int, float) or not 0 < target <= 1000:
            target = config.TARGET_HZ
        quality = summarize_capture(df, target, acceleration_unit(meta))
        max_gap = max(max_gap, quality["max_gap_ms"])
        for metric in (
            "gap_count",
            "duplicate_timestamps",
            "out_of_order_timestamps",
            "sequence_gaps",
        ):
            anomaly_counts[metric] += quality[metric]
        rates.append(quality["observed_hz"])
        if quality["gyro_coverage"] is not None:
            coverage.append(quality["gyro_coverage"])
        if quality["jitter_p95_ms"] is not None:
            jitters.append(quality["jitter_p95_ms"])
        if quality["dynamic_accel_rms_m_s2"] is not None:
            motion.append(quality["dynamic_accel_rms_m_s2"])
    return {
        "mode": "by_subject" if by_subject else "synthetic_demo",
        "sessions": sum(sources.values()),
        "samples": samples,
        "sources": dict(sources),
        "motion_contexts": dict(contexts),
        "eligibility": dict(outcomes),
        "candidate_windows": usable_windows,
        "duplicate_payloads": sum(n - 1 for n in usable_hashes.values()),
        "timing_anomalies": dict(anomaly_counts),
        "max_gap_ms": max_gap,
        "observed_hz_p50": float(np.median(rates)) if rates else None,
        "session_jitter_p95_ms_p50": float(np.median(jitters)) if jitters else None,
        "gyro_coverage_p50": float(np.median(coverage)) if coverage else None,
        "dynamic_accel_rms_p50_m_s2": float(np.median(motion)) if motion else None,
    }


def build_windows(raw_dir: Path | None = None, *, by_subject: bool = False) -> pd.DataFrame:
    rows: list[dict] = []
    sessions = iter_sessions(raw_dir or config.RAW_DIR)
    if not sessions:
        raise FileNotFoundError("Nenhuma sessão IMU disponível.")
    outcomes: Counter = Counter()
    seen_payloads: set[str] = set()
    for df, meta in sessions:
        frames, outcome = capture_windows(df, meta, by_subject)
        outcomes[outcome] += 1
        if not frames:
            continue
        session = meta.get("session_id")
        subject = meta.get("subject_id")
        if (
            not isinstance(session, str)
            or not session
            or not isinstance(subject, str)
            or not subject
        ):
            raise ValueError("Sessão rotulada requer IDs de sessão e participante.")
        payload_hash = meta["payload_sha256"]
        if payload_hash in seen_payloads:
            raise ValueError("O mesmo JSONL IMU aparece em mais de uma sessão elegível.")
        seen_payloads.add(payload_hash)
        origin = float(df["t"].min())
        for idx, frame in enumerate(frames):
            feats = extract_window_features(frame)
            rows.append(
                {
                    **feats,
                    "session_id": session,
                    "subject_id": subject,
                    "label": meta["label"],
                    "label_source": meta.get("label_source", "legacy"),
                    "motion_context": meta.get("motion_context"),
                    "window_index": idx,
                    "n_samples": len(frame),
                    "observed_samples": frame.attrs["observed_samples"],
                    "window_start_ms": float(frame["t"].iloc[0]) - origin,
                    "capture_schema_version": meta.get("schema_version", 1),
                    "payload_sha256": payload_hash,
                }
            )
    if not rows:
        raise ValueError("Sem janelas IMU rotuladas para o modo selecionado.")
    windows = pd.DataFrame(rows)
    sessions = windows.groupby(["subject_id", "session_id"], sort=True)
    if (sessions["label"].nunique() != 1).any() or windows.duplicated(
        ["subject_id", "session_id", "window_index"]
    ).any():
        raise ValueError("Sessões IMU duplicadas ou com rótulos conflitantes.")

    if by_subject:
        folds = subject_level_split(windows)
        fold_of = {key: name for name, keys in folds.items() for key in keys}
        windows["fold"] = windows["subject_id"].map(fold_of)
    else:
        # Keep identical session IDs from different devices distinct.
        session_keys = pd.MultiIndex.from_frame(windows[["subject_id", "session_id"]])
        session_id = pd.factorize(session_keys, sort=True)[0].astype(str)
        folds = session_level_split(session_id, windows["label"])
        fold_of = {key: name for name, keys in folds.items() for key in keys}
        windows["fold"] = pd.Series(session_id).map(fold_of)
    windows.attrs["evaluation_mode"] = "by_subject" if by_subject else "synthetic_demo"
    windows.attrs["capture_eligibility"] = dict(outcomes)
    return windows


def preprocess(raw_dir: Path | None = None, *, by_subject: bool = False) -> Path:
    config.PROCESSED_DIR.mkdir(parents=True, exist_ok=True)
    windows = build_windows(raw_dir, by_subject=by_subject)
    windows.to_parquet(config.WINDOWS_PATH, index=False)
    feat_cols = config.FEATURE_NAMES + [
        "session_id",
        "subject_id",
        "label",
        "label_source",
        "motion_context",
        "fold",
        "window_index",
        "window_start_ms",
        "observed_samples",
        "capture_schema_version",
        "payload_sha256",
    ]
    windows[feat_cols].to_parquet(config.FEATURES_PATH, index=False)
    return config.FEATURES_PATH
