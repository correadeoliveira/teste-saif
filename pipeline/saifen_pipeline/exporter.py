"""
Serialização dos artefatos consumíveis pelo frontend.

Convenções:
    - heatmap_points.json   : [[lat, lng, weight], ...] (Leaflet.heat)
    - heatmap_grid.geojson  : FeatureCollection de Polygons (Mapbox GL JS)
    - crimes.geojson        : FeatureCollection de Points (debug / Supabase)
    - summary.json          : estatísticas descritivas

Todos os arquivos vão para `output/heatmaps/` por padrão e podem ser
servidos estaticamente (Vercel/Netlify) ou ingeridos no Supabase
(via shape PostGIS).
"""

from __future__ import annotations

import json
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import numpy as np
import pandas as pd

from saifen_pipeline import cleaner, config, spatial
from saifen_pipeline.kde import KDEGrid


def _meta(extra: dict | None = None) -> dict[str, Any]:
    out = {
        "generator": "saifen_pipeline",
        "generated_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "version": config.PIPELINE_VERSION,
        "disclaimer": config.DISCLAIMER,
    }
    if extra:
        out.update(extra)
    return out


def write_heatmap_points(
    points: list[list[float]],
    path: Path | None = None,
    crime_type: str = "all",
    period: str = "all",
    extra_meta: dict | None = None,
) -> Path:
    """Salva pontos no formato Leaflet.heat ([[lat, lng, weight], ...])."""
    if path is None:
        path = config.HEATMAP_DIR / "heatmap_points.json"
    meta_extra = {"crime_type": crime_type, "period": period}
    if extra_meta:
        meta_extra.update(extra_meta)
    payload = {
        "meta": _meta(meta_extra),
        "count": len(points),
        "points": [[round(lat, 5), round(lng, 5), round(weight, 4)] for lat, lng, weight in points],
    }
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(payload, ensure_ascii=False, separators=(",", ":")))
    return path


def grid_to_geojson(
    grid: KDEGrid,
    min_density: float = config.KDE_MIN_DENSITY,
    mask: np.ndarray | None = None,
) -> dict[str, Any]:
    """
    Converte um KDEGrid em FeatureCollection de quadrículas (Polygon).

    Cada feature tem `properties.density ∈ [0,1]`, pronto para
    `fill-opacity` interpolado no Mapbox GL JS.

    Células abaixo de `min_density` são descartadas para enxugar o JSON.
    """
    xi, yi, zi = grid.xi, grid.yi, grid.zi
    west, south, east, north = grid.bbox
    x_edges = np.r_[west, (xi[1:] + xi[:-1]) / 2, east]
    y_edges = np.r_[south, (yi[1:] + yi[:-1]) / 2, north]

    features: list[dict[str, Any]] = []
    for i in range(len(yi)):
        for j in range(len(xi)):
            d = float(zi[i, j])
            if d < min_density or (mask is not None and not mask[i, j]):
                continue
            features.append(
                {
                    "type": "Feature",
                    "properties": {"density": round(d, 4)},
                    "geometry": {
                        "type": "Polygon",
                        "coordinates": [
                            [
                                [x_edges[j], y_edges[i]],
                                [x_edges[j + 1], y_edges[i]],
                                [x_edges[j + 1], y_edges[i + 1]],
                                [x_edges[j], y_edges[i + 1]],
                                [x_edges[j], y_edges[i]],
                            ]
                        ],
                    },
                }
            )

    return {
        "type": "FeatureCollection",
        "bbox": list(grid.bbox),
        "metadata": _meta(
            {
                "grid_size": len(xi),
                "n_points": grid.n_points,
                "bandwidth": grid.bandwidth,
                "min_density_threshold": min_density,
            }
        ),
        "features": features,
    }


def write_heatmap_grid(
    grid: KDEGrid,
    path: Path | None = None,
    min_density: float = config.KDE_MIN_DENSITY,
    mask: np.ndarray | None = None,
) -> Path:
    if path is None:
        path = config.HEATMAP_DIR / "heatmap_grid.geojson"
    fc = grid_to_geojson(grid, min_density=min_density, mask=mask)
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(fc, ensure_ascii=False, separators=(",", ":")))
    return path


def write_compact_grid(
    grid: KDEGrid,
    df: pd.DataFrame,
    path: Path,
    model_params: dict,
    mask: np.ndarray | None,
) -> Path:
    """Grade KDE completa para consulta local, antes do corte do GeoJSON."""
    outside, nodata, scale = -2, -1, 1_000_000
    # Não confundir um valor positivo muito pequeno, arredondado para zero,
    # com uma célula sem nenhuma observação alcançada pelo kernel.
    values = np.rint(grid.zi.astype(float) * scale).astype(np.int32)
    values[grid.zi <= 0] = nodata
    # Arredondar para cima mantém o teste nearest_m <= 500 conservador.
    nearest = np.ceil(spatial.nearest_incident_m(df, grid.xi, grid.yi)).astype(np.int32)
    if mask is not None:
        values[~mask] = outside
        nearest[~mask] = outside
    payload = {
        "meta": _meta(
            {
                **model_params,
                "source": df.attrs.get("source"),
                "source_file": df.attrs.get("source_file"),
                "source_year": df.attrs.get("source_year"),
                "source_sha256": df.attrs.get("source_sha256"),
                "date_range": cleaner.occurrence_date_range(df),
                "incident_count": len(df),
                "municipality_ibge": df.attrs.get("municipality_ibge"),
                "crime_type": "all",
                "period": "all",
                "weight": "relative_kde",
                "normalization_peak": grid.normalization_peak,
                "support_radius_m": grid.support_radius_m,
                "local_radius_m": config.KDE_LOCAL_RADIUS_M,
                "order": "south_to_north_west_to_east",
            }
        ),
        "bbox": list(grid.bbox),
        "width": len(grid.xi),
        "height": len(grid.yi),
        "scale": scale,
        "outside": outside,
        "nodata": nodata,
        "values": values.ravel().tolist(),
        "nearest_m": nearest.ravel().tolist(),
    }
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(
        json.dumps(payload, ensure_ascii=False, separators=(",", ":"), allow_nan=False),
        encoding="utf-8",
    )
    return path


def write_crimes_geojson(
    df: pd.DataFrame,
    path: Path | None = None,
    keep_cols: tuple[str, ...] = (
        "crime_type",
        "period",
        "occurred_at",
        "neighborhood",
        "phone_brand",
    ),
) -> Path:
    """Exporta cada ocorrência como Point (útil para debug / camadas de marker)."""
    if path is None:
        path = config.HEATMAP_DIR / "crimes.geojson"
    features = []
    for row in df.itertuples(index=False):
        props = {}
        for c in keep_cols:
            v = getattr(row, c, None)
            if isinstance(v, (pd.Timestamp, datetime)):
                v = v.isoformat()
            elif isinstance(v, float) and np.isnan(v) or v is None or pd.isna(v):
                v = None
            props[c] = v

        features.append(
            {
                "type": "Feature",
                "properties": props,
                "geometry": {
                    "type": "Point",
                    "coordinates": [float(row.lng), float(row.lat)],
                },
            }
        )

    fc = {
        "type": "FeatureCollection",
        "metadata": _meta({"count": len(features)}),
        "features": features,
    }
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(fc, ensure_ascii=False, separators=(",", ":")))
    return path


def write_summary(
    summary: dict,
    path: Path | None = None,
) -> Path:
    if path is None:
        path = config.OUTPUT_DIR / "summary.json"
    payload = {"meta": _meta(), **summary}
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(payload, ensure_ascii=False, indent=2))
    return path


def write_processed_parquet(
    df: pd.DataFrame,
    path: Path | None = None,
) -> Path:
    """Cache local em parquet (ignored pelo git)."""
    if path is None:
        path = config.PROCESSED_DIR / "celulares_clean.parquet"
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    df.to_parquet(path, index=False)
    return path
