from __future__ import annotations

from collections.abc import Iterator

import numpy as np
import pandas as pd

from behavior_pipeline import config


def max_sample_gap_ms(target_hz: float) -> float:
    return max(100.0, 5 * 1000.0 / target_hz)


def is_synthetic(meta: dict) -> bool:
    if meta.get("schema_version") == 2:
        return meta["capture"]["source"] == "synthetic"
    return meta.get("platform") == "synthetic" or str(meta.get("activity", "")).endswith("_sim")


def acceleration_unit(meta: dict) -> str | None:
    if meta.get("schema_version") == 2 or is_synthetic(meta):
        return "m/s2"
    if meta.get("legacy_acceleration_unit") in ("g", "m/s2"):
        return meta["legacy_acceleration_unit"]
    # The previous Expo recorder persisted the accelerometer's g values verbatim.
    if str(meta.get("platform", "")).startswith(("ios@", "android@", "web@")):
        return "g"
    return None


def normalize_acceleration(df: pd.DataFrame, unit: str) -> pd.DataFrame:
    if unit != "g":
        return df
    return df.assign(**{axis: df[axis] * config.STANDARD_GRAVITY for axis in ("ax", "ay", "az")})


def _clocks(df: pd.DataFrame) -> np.ndarray:
    return df["clock"].to_numpy() if "clock" in df else np.full(len(df), "", dtype=object)


def _percentile(values: np.ndarray, q: float) -> float | None:
    return float(np.percentile(values, q)) if len(values) else None


def summarize_capture(
    df: pd.DataFrame, target_hz: float = config.TARGET_HZ, unit: str | None = "m/s2"
) -> dict:
    times = df["t"].to_numpy()
    clocks = _clocks(df)
    deltas = np.diff(times)
    same_clock = clocks[1:] == clocks[:-1]
    positive = same_clock & (deltas > 0)
    intervals = deltas[positive]
    span = intervals.sum()
    interval_p50 = _percentile(intervals, 50)
    delivery_jitter = np.array([])
    if "delivery_ms" in df:
        delivery_delta = np.diff(df["delivery_ms"].to_numpy())
        use_delivery = positive & (clocks[1:] == "sensor") & np.isfinite(delivery_delta)
        delivery_jitter = np.abs(delivery_delta[use_delivery] - deltas[use_delivery])
    gyro = df.dropna(subset=["gyro_age_ms"]) if "gyro_age_ms" in df else df.iloc[:0]
    gyro_ages = gyro["gyro_age_ms"].to_numpy() if len(gyro) else np.array([])
    accel = df[["ax", "ay", "az"]].to_numpy() if unit and len(df) else np.empty((0, 3))
    if unit == "g":
        accel = accel * config.STANDARD_GRAVITY
    gyro_vectors = gyro[["gx", "gy", "gz"]].to_numpy()
    sensor_timestamps = int(np.count_nonzero(clocks == "sensor"))
    measured_timestamps = sensor_timestamps + int(np.count_nonzero(clocks == "monotonic"))
    seq = df["seq"].to_numpy() if "seq" in df else np.array([])
    return {
        "duration_ms": float(times.max() - times.min()) if len(times) else 0.0,
        "observed_hz": float(1000 * len(intervals) / span) if span > 0 else 0.0,
        "interval_p50_ms": interval_p50,
        "jitter_p95_ms": _percentile(np.abs(intervals - interval_p50), 95)
        if interval_p50 is not None
        else None,
        "delivery_jitter_p95_ms": _percentile(delivery_jitter, 95),
        "max_gap_ms": float(intervals.max()) if len(intervals) else 0.0,
        "gap_count": int(np.count_nonzero(intervals > max_sample_gap_ms(target_hz) + 1e-6)),
        "duplicate_timestamps": int(df["t"].duplicated().sum()),
        "out_of_order_timestamps": int(np.count_nonzero(same_clock & (deltas < 0))),
        "sequence_gaps": int(np.maximum(np.diff(seq, prepend=-1) - 1, 0).sum()),
        "sensor_timestamp_fraction": sensor_timestamps / measured_timestamps
        if measured_timestamps
        else None,
        "gyro_coverage": len(gyro_ages) / len(df) if "gyro_age_ms" in df and len(df) else None,
        "gyro_age_p95_ms": _percentile(gyro_ages, 95),
        "accel_magnitude_p50_m_s2": _percentile(np.linalg.norm(accel, axis=1), 50),
        "dynamic_accel_rms_m_s2": float(np.sqrt(accel.var(axis=0).sum())) if len(accel) else None,
        "gyro_magnitude_rms_rad_s": float(np.sqrt(np.square(gyro_vectors).sum(axis=1).mean()))
        if len(gyro_vectors)
        else None,
    }


def continuous_segments(
    df: pd.DataFrame, target_hz: float, require_gyro: bool
) -> Iterator[pd.DataFrame]:
    valid = np.isfinite(df[list(config.SAMPLE_COLUMNS)].to_numpy(dtype=float)).all(axis=1)
    if require_gyro and "gyro_age_ms" in df:
        valid &= df["gyro_age_ms"].notna().to_numpy()
    df = df.loc[valid]
    times = df["t"].to_numpy()
    deltas = np.diff(times)
    clocks = _clocks(df)
    breaks = (deltas < 0) | (deltas > max_sample_gap_ms(target_hz) + 1e-6)
    breaks |= clocks[1:] != clocks[:-1]
    start = 0
    for end in np.append(np.flatnonzero(breaks) + 1, len(df)):
        if end > start:
            yield df.iloc[start:end].drop_duplicates("t", keep="last")
        start = end
