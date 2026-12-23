from __future__ import annotations

from collections import Counter
from dataclasses import dataclass
from pathlib import Path

import numpy as np
import pandas as pd

from behavior_pipeline import config
from behavior_pipeline.features import window_frames
from behavior_pipeline.io import iter_sessions

FEATURES = (
    "magnitude_mean", "magnitude_std", "magnitude_delta_rms",
    "vector_energy", "vector_jerk_rms", "periodicity",
)
SCALE_FLOORS = np.array([0.10, 0.07, 0.04, 0.10, 2.0, 0.20])
MIN_WINDOWS = 2


@dataclass(frozen=True)
class Capture:
    subject: str
    context: str
    label: str
    platform: str
    features: np.ndarray


def motion_features(frame: pd.DataFrame, hz: float = config.TARGET_HZ) -> np.ndarray:
    acceleration = frame[["ax", "ay", "az"]].to_numpy()
    magnitude = np.linalg.norm(acceleration, axis=1)
    dynamic = acceleration - acceleration.mean(axis=0)
    energy = np.sum(dynamic**2)
    # Autocorrelation over lags of 250–1000 ms. Dampen tiny noise at rest.
    lags = range(int(np.ceil(hz / 4)), min(int(hz), len(frame) // 2) + 1)
    peak = max((np.sum(dynamic[lag:] * dynamic[:-lag]) for lag in lags), default=0)
    gyro = np.nan
    if "gyro_age_ms" in frame:
        observed = frame["gyro_age_ms"].notna()
        if observed.mean() >= config.MIN_WINDOW_COVERAGE:
            angular = frame.loc[observed, ["gx", "gy", "gz"]].to_numpy()
            gyro = np.sqrt(np.mean(np.sum(angular**2, axis=1)))
    return np.array(
        [
            magnitude.mean(),
            magnitude.std(),
            np.sqrt(np.mean(np.diff(magnitude) ** 2)),
            energy / len(frame),
            np.sqrt(np.mean(np.sum(np.diff(acceleration, axis=0) ** 2, axis=1))) * hz,
            max(0, peak) / (energy + len(frame) * 0.05**2),
            gyro,
        ]
    )


def _window_features(samples: pd.DataFrame, model: dict) -> np.ndarray:
    frames = window_frames(samples, model["window_ms"], model["overlap"], model["sample_rate_hz"])
    rows = [motion_features(frame, model["sample_rate_hz"]) for frame in frames]
    # A window made entirely of zeroes is missing signal, even at the right cadence.
    valid = [row for row in rows if row[0] > 0 and np.isfinite(row[:-1]).all()]
    return np.array(valid).reshape(-1, len(FEATURES) + 1)


def _distance(features: np.ndarray, reference: dict) -> np.ndarray:
    residual = (features[:, :-1] - reference["center"]) / reference["scale"]
    squared = np.sum(residual**2, axis=1)
    count = np.full(len(features), len(FEATURES))
    if "gyro_rms" in reference:
        ref = reference["gyro_rms"]
        available = np.isfinite(features[:, -1])
        squared[available] += ((features[available, -1] - ref["center"]) / ref["scale"]) ** 2
        count[available] += 1
    return np.sqrt(squared / count)


def score_motion(features: np.ndarray, model: dict) -> dict:
    n_windows = len(features)
    if n_windows < MIN_WINDOWS or not np.isfinite(features[:, :-1]).all():
        return {"status": "insufficient_signal", "n_windows": n_windows}
    # A context may change between windows. Use the nearest normal reference for each.
    names = sorted(model["contexts"])
    ratios = np.column_stack(
        [
            _distance(features, model["contexts"][name]) / model["contexts"][name]["threshold"]
            for name in names
        ]
    )
    nearest = np.argmin(ratios, axis=1)
    scores = ratios[np.arange(n_windows), nearest]
    score = float(np.median(scores))
    if not np.isfinite(score):
        return {"status": "insufficient_signal", "n_windows": n_windows}
    return {
        "status": "atypical" if score > 1 else "expected",
        "score": score,
        "context": names[int(np.bincount(nearest).argmax())],
        "n_windows": n_windows,
    }


def _base_model(mode: str) -> dict:
    return {
        "type": "motion_baseline",
        "version": "2.0.0",
        "evaluation_mode": mode,
        "window_ms": config.WINDOW_MS,
        "overlap": config.WINDOW_OVERLAP,
        "sample_rate_hz": config.TARGET_HZ,
        "feature_names": list(FEATURES),
        "contexts": {},
    }


def _demo_signal(context: str, seed: int, *, atypical: bool = False) -> pd.DataFrame:
    t = np.arange(10 * config.TARGET_HZ) * (1000 / config.TARGET_HZ)
    sec = t / 1000
    amplitude = 4.0 if atypical else (0.05 if context == "stationary" else 0.75)
    frequency = 5.2 if atypical else (0.8 if context == "stationary" else 1.8)
    phase = seed / 3 + (0.13 if context == "walking" else 0)
    signal = amplitude * (1 + 0.12 * np.sin(seed)) * np.sin(2 * np.pi * frequency * sec + phase)
    return pd.DataFrame(
        {
            "t": t,
            "ax": np.zeros_like(t),
            "ay": np.zeros_like(t),
            "az": config.STANDARD_GRAVITY + signal + 0.01 * np.sin(2 * np.pi * 8 * sec),
            "gx": 0.25 * signal,
            "gyro_age_ms": np.zeros_like(t),
            "gy": np.zeros_like(t),
            "gz": np.zeros_like(t),
        }
    )


def _demo_captures(model: dict) -> list[Capture]:
    return [
        Capture(
            str(seed),
            context,
            label,
            "synthetic",
            _window_features(_demo_signal(context, seed, atypical=label == "atypical"), model),
        )
        for seed in range(12)
        for context in ("stationary", "walking")
        for label in ("normal_presumed", "atypical")
    ]


def _device_captures(raw_dir: Path, model: dict) -> tuple[list[Capture], Counter]:
    captures = []
    exclusions: Counter = Counter()
    seen: set[str] = set()
    for samples, meta in iter_sessions(raw_dir):
        if meta.get("schema_version") != 2 or meta["capture"]["source"] != "device":
            exclusions["other_source"] += 1
            continue
        if samples.empty:
            exclusions["empty_capture"] += 1
            continue
        label, context = meta.get("motion_label"), meta.get("motion_context")
        if label not in config.MOTION_LABELS or context not in config.MOTION_CONTEXTS:
            exclusions["missing_annotation"] += 1
            continue
        subject = meta.get("subject_id")
        if not isinstance(subject, str) or subject in ("", "unknown", "local-user"):
            exclusions["missing_participant"] += 1
            continue
        payload_hash = meta["payload_sha256"]
        if payload_hash in seen:
            raise ValueError("Capturas de movimento com JSONL duplicado.")
        seen.add(payload_hash)
        platform = str(meta.get("platform", "unknown")).split("@", 1)[0]
        if platform not in ("ios", "android", "web"):
            platform = "unknown"
        captures.append(
            Capture(subject, context, label, platform, _window_features(samples, model))
        )
    return captures, exclusions


def _evaluate(captures: list[Capture], model: dict) -> dict:
    counts: Counter = Counter()
    contexts: dict[str, Counter] = {}
    platforms: dict[str, Counter] = {}
    for capture in captures:
        result = score_motion(capture.features, model)
        kind = "atypical" if capture.label == "atypical" else "normal"
        outcome = f"{kind}_{result['status']}"
        counts[outcome] += 1
        contexts.setdefault(capture.context, Counter())[outcome] += 1
        platforms.setdefault(capture.platform, Counter())[outcome] += 1

    def rates(group: Counter) -> dict:
        scored = group["normal_expected"] + group["normal_atypical"]
        total = scored + group["normal_insufficient_signal"]
        deviating = group["atypical_expected"] + group["atypical_atypical"]
        attempts = deviating + group["atypical_insufficient_signal"]
        return {
            "sessions": total + attempts,
            "scored": scored + deviating,
            "atypical_attempts": attempts,
            "atypical_scored": deviating,
            "atypical_detection_rate": group["atypical_atypical"] / deviating
            if deviating
            else None,
            "atypical_insufficient_rate": group["atypical_insufficient_signal"] / attempts
            if attempts
            else None,
            "normal_attempts": total,
            "normal_scored": scored,
            "normal_alert_rate": group["normal_atypical"] / scored if scored else None,
            "normal_insufficient_rate": group["normal_insufficient_signal"] / total
            if total
            else None,
            "outcomes": dict(group),
        }

    return {
        **rates(counts),
        "by_context": {key: rates(group) for key, group in contexts.items()},
        "by_platform": {key: rates(group) for key, group in platforms.items()},
    }


def _partition(captures: list[Capture]) -> tuple[set[str], set[str]]:
    subjects = sorted({c.subject for c in captures if c.label in config.NORMAL_MOTION_LABELS})
    if len(subjects) < 3:
        raise ValueError("São necessários três participantes com capturas normais anotadas.")
    np.random.default_rng(42).shuffle(subjects)
    held_out = max(1, len(subjects) // 5)
    return set(subjects[: -2 * held_out]), set(subjects[-2 * held_out : -held_out])


def train_motion(raw_dir: Path, *, demo: bool = False) -> tuple[dict, dict]:
    model = _base_model("synthetic_demo" if demo else "normal_device_use")
    captures, exclusions = (
        (_demo_captures(model), Counter()) if demo else _device_captures(raw_dir, model)
    )
    train, validation = _partition(captures)
    normal = [
        c
        for c in captures
        if c.label in config.NORMAL_MOTION_LABELS and len(c.features) >= MIN_WINDOWS
    ]
    for context in sorted({c.context for c in normal}):
        training = [c for c in normal if c.context == context and c.subject in train]
        calibration = [c for c in normal if c.context == context and c.subject in validation]
        if not training or not calibration:
            exclusions["context_without_calibration"] += 1
            continue
        # Equal weight per session when fitting the center and robust scale.
        representatives = np.array([np.median(c.features[:, :-1], axis=0) for c in training])
        center = np.median(representatives, axis=0)
        mad = np.median(np.abs(representatives - center), axis=0)
        ref = {"center": center.tolist(), "scale": np.maximum(1.4826 * mad, SCALE_FLOORS).tolist()}
        gyro = [
            np.nanmedian(c.features[:, -1])
            for c in training
            if np.isfinite(c.features[:, -1]).any()
        ]
        if gyro and any(np.isfinite(c.features[:, -1]).any() for c in calibration):
            gyro_center = np.median(gyro)
            gyro_mad = np.median(np.abs(gyro - gyro_center))
            ref["gyro_rms"] = {
                "center": float(gyro_center), "scale": max(0.05, float(1.4826 * gyro_mad))
            }
        scores = [np.median(_distance(c.features, ref)) for c in calibration]
        ref["threshold"] = max(1.0, float(np.quantile(scores, 0.95)))
        model["contexts"][context] = ref
    if not model["contexts"]:
        raise ValueError("Nenhum contexto tem sessões normais em treino e calibração.")

    test = [c for c in captures if c.subject not in train and c.subject not in validation]
    evaluation = _evaluate(test, model)
    missing = [
        context for context in model["contexts"]
        if not evaluation["by_context"].get(context, {}).get("normal_scored")
    ]
    return model, {
        "mode": model["evaluation_mode"],
        "labels": dict(Counter(c.label for c in captures)),
        "exclusions": dict(exclusions),
        "contexts": sorted(model["contexts"]),
        "participants": {
            "train": len(train),
            "validation": len(validation),
            "test": len({c.subject for c in test}),
        },
        "test": evaluation,
        "contexts_without_scored_test": missing,
    }


def motion_parity_fixture(model: dict) -> dict:
    samples = _demo_signal("walking", 13).iloc[:151].copy()
    without_gyro = samples.drop(columns="gyro_age_ms")
    rotation = without_gyro.copy()
    phase = rotation["t"] * (2 * np.pi * 1.8 / 1000)
    rotation["az"] = 0.0
    rotation["ax"] = config.STANDARD_GRAVITY * np.cos(phase)
    rotation["ay"] = config.STANDARD_GRAVITY * np.sin(phase)
    zero = without_gyro.assign(ax=0.0, ay=0.0, az=0.0)
    cases = {"accelerometer_only": without_gyro, "rotation": rotation, "zero": zero}
    return {
        "source": "synthetic",
        "samples": samples.to_dict(orient="records"),
        "result": score_motion(_window_features(samples, model), model),
        "variants": {
            name: score_motion(_window_features(frame, model), model)
            for name, frame in cases.items()
        },
    }
