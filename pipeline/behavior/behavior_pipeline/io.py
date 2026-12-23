from __future__ import annotations

import json
from hashlib import sha256
from pathlib import Path

import numpy as np
import pandas as pd

from behavior_pipeline.config import MAX_GYRO_AGE_MS, RAW_DIR, SAMPLE_COLUMNS, SAMPLE_DIAGNOSTICS


def _invalid_json_number(_value: str) -> None:
    raise ValueError("Constante numérica inválida em JSON IMU.")


def parse_jsonl(payload: bytes) -> pd.DataFrame:
    rows = [
        json.loads(line, parse_constant=_invalid_json_number)
        for line in payload.splitlines()
        if line.strip()
    ]
    if not rows:
        return pd.DataFrame(columns=list(SAMPLE_COLUMNS))
    if not all(isinstance(row, dict) for row in rows):
        raise ValueError("Cada linha IMU precisa ser um objeto JSON.")
    df = pd.DataFrame(rows)
    if any(c not in df for c in SAMPLE_COLUMNS):
        raise ValueError("Amostra IMU sem todas as colunas do sinal.")
    cols = [*SAMPLE_COLUMNS, *(c for c in SAMPLE_DIAGNOSTICS if c in df)]
    numbers = [c for c in cols if c != "clock"]
    try:
        return df[cols].astype(dict.fromkeys(numbers, float))
    except (TypeError, ValueError, OverflowError) as exc:
        raise ValueError("Amostra IMU com campo numérico inválido.") from exc


def load_meta(path: Path) -> dict:
    meta = json.loads(path.read_text(encoding="utf-8"), parse_constant=_invalid_json_number)
    if not isinstance(meta, dict):
        raise ValueError("Metadados IMU precisam ser um objeto JSON.")
    return meta


def read_capture(payload: bytes, meta: dict) -> pd.DataFrame:
    df = parse_jsonl(payload)
    declared_hash = meta.get("payload_sha256")
    if declared_hash is not None and declared_hash != sha256(payload).hexdigest():
        raise ValueError("SHA-256 do JSONL IMU difere do manifesto.")
    version = meta.get("schema_version", 1)
    if type(version) is not int or version not in (1, 2):
        raise ValueError("Versão de captura IMU desconhecida.")
    if ("n_samples" in meta or version == 2) and meta.get("n_samples") != len(df):
        raise ValueError("Contagem do manifesto IMU difere do JSONL.")
    if not np.isfinite(df[list(SAMPLE_COLUMNS)].to_numpy(dtype=float)).all():
        raise ValueError("Amostras IMU precisam de tempo e eixos finitos.")
    if version == 2:
        _validate_v2(df, meta)
    return df


def _validate_v2(df: pd.DataFrame, meta: dict) -> None:
    capture = meta.get("capture")
    if (
        not isinstance(capture, dict)
        or capture.get("source") not in ("device", "synthetic")
        or capture.get("timestamp_unit") != "ms"
        or capture.get("acceleration_unit") != "m/s2"
        or capture.get("angular_velocity_unit") != "rad/s"
    ):
        raise ValueError("Proveniência ou unidade inválida na captura IMU v2.")
    target = meta.get("sample_rate_target_hz")
    if type(target) not in (float, int) or not 0 < target <= 1000:
        raise ValueError("Taxa nominal inválida na captura IMU v2.")
    if df.empty:
        return
    device = capture["source"] == "device"
    if device and (
        meta.get("platform") == "synthetic" or str(meta.get("activity", "")).endswith("_sim")
    ):
        raise ValueError("Proveniência da captura IMU conflita com a sessão sintética.")
    clocks = ("sensor", "monotonic") if device else ("synthetic",)
    required = (
        ("seq", "clock", "gyro_age_ms", "delivery_ms")
        if device
        else ("seq", "clock", "gyro_age_ms")
    )
    if any(c not in df for c in required) or not df["clock"].isin(clocks).all():
        raise ValueError("Relógio ou diagnóstico ausente na captura IMU v2.")
    seq = df["seq"].to_numpy()
    if (
        not np.isfinite(seq).all()
        or seq[0] < 0
        or (seq % 1 != 0).any()
        or (np.diff(seq) <= 0).any()
    ):
        raise ValueError("Sequência inválida na captura IMU v2.")
    if "delivery_ms" in df:
        delivery = df["delivery_ms"].to_numpy()
        if not np.isfinite(delivery).all() or delivery[0] < 0 or (np.diff(delivery) < 0).any():
            raise ValueError("Tempo de entrega inválido na captura IMU v2.")
    if not df["gyro_age_ms"].dropna().between(0, MAX_GYRO_AGE_MS).all():
        raise ValueError("Idade do giroscópio inválida na captura IMU v2.")


def iter_sessions(raw_dir: Path | None = None) -> list[tuple[pd.DataFrame, dict]]:
    root = raw_dir or RAW_DIR
    out: list[tuple[pd.DataFrame, dict]] = []
    if not root.exists():
        return out
    for meta_path in sorted(root.glob("*/*.meta.json")):
        session_id = meta_path.name.replace(".meta.json", "")
        jsonl = meta_path.with_name(f"{session_id}.jsonl")
        if not jsonl.exists():
            raise FileNotFoundError(jsonl)
        meta = load_meta(meta_path)
        payload = jsonl.read_bytes()
        df = read_capture(payload, meta)
        meta.setdefault("payload_sha256", sha256(payload).hexdigest())
        out.append((df, meta))
    return out
