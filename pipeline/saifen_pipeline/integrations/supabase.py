"""Envio de snapshots SSP ao Supabase com uma troca transacional."""

from __future__ import annotations

import argparse
import json
import os
import sys
from typing import Any

import pandas as pd

from saifen_pipeline import config, publish

try:
    from dotenv import load_dotenv
except ImportError:  # pragma: no cover - dep mínima
    load_dotenv = None  # type: ignore[assignment]

try:
    from supabase import Client, create_client
except ImportError:  # pragma: no cover - dep opcional
    Client = None  # type: ignore[assignment]
    create_client = None  # type: ignore[assignment]


CHUNK_SIZE = 1000


def _ensure_deps() -> None:
    if create_client is None:
        raise RuntimeError(
            "Dependência 'supabase' ausente. Instale com:\n"
            "    pip install -e pipeline[supabase]\n"
            "ou\n"
            "    pip install supabase python-dotenv"
        )


def load_env() -> tuple[str, str]:
    """Carrega .env (na raiz do monorepo) e retorna (URL, SERVICE_KEY)."""
    if load_dotenv is not None:
        load_dotenv(config.ROOT_DIR / ".env")
    url = os.getenv("SUPABASE_URL")
    key = os.getenv("SUPABASE_SERVICE_KEY")
    if not (url and key):
        raise RuntimeError(
            "Variáveis SUPABASE_URL e SUPABASE_SERVICE_KEY não definidas. "
            f"Crie um arquivo {config.ROOT_DIR / '.env'} (veja supabase/README.md)."
        )
    return url, key


def get_client():
    """Retorna um Supabase Client autenticado com a service key."""
    _ensure_deps()
    url, key = load_env()
    return create_client(url, key)


def publish_snapshot(
    client,
    run_id: str,
    crimes: list[dict[str, Any]] | None,
    grid: list[dict[str, Any]] | None,
) -> dict[str, Any]:
    """None preserva o conjunto correspondente. Listas vazias são rejeitadas."""
    if (crimes is None and grid is None) or crimes == [] or grid == []:
        raise ValueError("Publicação SSP vazia.")
    expected = {
        "run_id": run_id,
        "crimes": len(crimes) if crimes is not None else None,
        "cells": len(grid) if grid is not None else None,
    }
    publication_id = (
        client.rpc(
            "begin_ssp_publication",
            {
                "p_run_id": run_id,
                "p_crime_count": expected["crimes"],
                "p_cell_count": expected["cells"],
            },
        )
        .execute()
        .data
    )
    for kind, rows in (("crimes", crimes), ("grid", grid)):
        if rows is None:
            continue
        for offset in range(0, len(rows), CHUNK_SIZE):
            client.rpc(
                "stage_ssp_batch",
                {
                    "p_publication_id": publication_id,
                    "p_kind": kind,
                    "p_offset": offset,
                    "p_rows": rows[offset : offset + CHUNK_SIZE],
                },
            ).execute()
    result = client.rpc("publish_ssp", {"p_publication_id": publication_id}).execute().data
    if result != expected:
        raise RuntimeError("O recibo do Supabase diverge do inventário enviado.")
    return result


def _crime_records(manifest: dict) -> list[dict]:
    df = pd.read_parquet(config.PROCESSED_DIR / "celulares_clean.parquet")
    summary = json.loads((config.OUTPUT_DIR / "summary.json").read_text(encoding="utf-8"))
    if (
        df.attrs.get("source_sha256") != manifest["source_sha256"]
        or df.attrs.get("pipeline_version") != summary["meta"]["version"]
        or not df["source_file"].eq(manifest["source_file"]).fillna(False).all()
        or len(df) != summary["total_incidents"]
    ):
        raise ValueError("O parquet diverge da publicação. Rode npm run train:force.")
    if df["bo_number"].dropna().duplicated().any():
        raise ValueError("BO duplicado. Reprocesse a fonte com deduplicação.")
    columns = [
        "lat",
        "lng",
        "crime_type",
        "period",
        "occurred_at",
        "neighborhood",
        "city",
        "street",
        "police_unit",
        "phone_brand",
        "bo_number",
        "source_file",
    ]
    records = df[columns].copy()
    records["occurred_at"] = records["occurred_at"].dt.tz_localize("America/Sao_Paulo")
    return json.loads(records.to_json(orient="records", date_format="iso", double_precision=15))


def _grid_records() -> list[dict]:
    path = config.HEATMAP_DIR / "heatmap_grid.geojson"
    features = json.loads(path.read_text(encoding="utf-8"))["features"]
    rows = []
    for feature in features:
        geometry = feature["geometry"]
        if geometry["type"] != "Polygon" or len(geometry["coordinates"]) != 1:
            raise ValueError("Célula inválida no GeoJSON da grade.")
        ring = geometry["coordinates"][0]
        coords = ", ".join(f"{float(lng)} {float(lat)}" for lng, lat in ring)
        rows.append(
            {
                "density": float(feature["properties"]["density"]),
                "cell": f"SRID=4326;POLYGON(({coords}))",
            }
        )
    return rows


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--truncate",
        action="store_true",
        help="Compatibilidade. A troca do recorte SSP já é atômica.",
    )
    selection = parser.add_mutually_exclusive_group()
    selection.add_argument(
        "--grid-only", action="store_true", help="Atualiza apenas a grade geral."
    )
    selection.add_argument(
        "--crimes-only", action="store_true", help="Atualiza apenas as ocorrências SSP."
    )
    args = parser.parse_args()

    try:
        with publish.publication_lock():
            if publish.current_fingerprint() is None:
                raise ValueError("Inventário inválido. Rode npm run train.")
            manifest = json.loads(config.CURRENT_RUN_PATH.read_text(encoding="utf-8"))
            crimes = None if args.grid_only else _crime_records(manifest)
            grid = None if args.crimes_only else _grid_records()
    except (KeyError, OSError, ValueError) as exc:
        print(f"Falha na validação local: {exc}", file=sys.stderr)
        return 1
    try:
        receipt = publish_snapshot(get_client(), manifest["run_id"], crimes, grid)
    except Exception as exc:
        # Erros do SDK podem incluir as credenciais ou partes do lote.
        print(
            f"Falha ao publicar no Supabase ({type(exc).__name__}). Confira a configuração e as migrations.",
            file=sys.stderr,
        )
        return 1
    print(json.dumps(receipt, ensure_ascii=False))
    return 0
