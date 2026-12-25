"""Smoke tests para saifen_pipeline.cleaner."""

from __future__ import annotations

import pandas as pd

from saifen_pipeline import cleaner, config


def _fake_raw(extra_rows: list[dict] | None = None) -> pd.DataFrame:
    """Replica colunas-chave da sheet CELULAR_<ANO> da SSP-SP."""
    rows = [
        # válido: SP, furto, manhã
        {
            config.SSP_LAT_COL: -23.5505,
            config.SSP_LNG_COL: -46.6333,
            config.SSP_RUBRICA_COL: "Furto (art. 155)",
            config.SSP_HORA_OCORRENCIA_COL: pd.Timestamp("2026-01-01 10:30:00"),
            config.SSP_PERIODO_COL: None,
            config.SSP_DATA_OCORRENCIA_COL: pd.Timestamp("2026-01-01"),
            config.SSP_BAIRRO_COL: "  centro ",
            config.SSP_CIDADE_COL: "S.PAULO",
            "NUM_BO": "BO-1",
            "VERSAO": 1,
            "ANO_BO": 2026,
        },
        # válido: SP, roubo, noite
        {
            config.SSP_LAT_COL: -23.560,
            config.SSP_LNG_COL: -46.660,
            config.SSP_RUBRICA_COL: "Roubo (art. 157)",
            config.SSP_HORA_OCORRENCIA_COL: pd.Timestamp("2026-01-02 22:00:00"),
            config.SSP_PERIODO_COL: None,
            config.SSP_DATA_OCORRENCIA_COL: pd.Timestamp("2026-01-02"),
            config.SSP_BAIRRO_COL: "PAULISTA",
            config.SSP_CIDADE_COL: "S.PAULO",
            "NUM_BO": "BO-2",
            "VERSAO": 1,
            "ANO_BO": 2026,
        },
        # inválido: fora da bbox
        {
            config.SSP_LAT_COL: -10.0,
            config.SSP_LNG_COL: -50.0,
            config.SSP_RUBRICA_COL: "Furto",
            config.SSP_HORA_OCORRENCIA_COL: None,
            config.SSP_PERIODO_COL: "Manhã",
            config.SSP_DATA_OCORRENCIA_COL: pd.NaT,
            config.SSP_BAIRRO_COL: "X",
            config.SSP_CIDADE_COL: "Y",
            "NUM_BO": "BO-3",
            "VERSAO": 1,
            "ANO_BO": 2026,
        },
        # inválido: lat/lng nulos
        {
            config.SSP_LAT_COL: None,
            config.SSP_LNG_COL: None,
            config.SSP_RUBRICA_COL: "Furto",
            config.SSP_HORA_OCORRENCIA_COL: None,
            config.SSP_PERIODO_COL: None,
            config.SSP_DATA_OCORRENCIA_COL: pd.NaT,
            config.SSP_BAIRRO_COL: None,
            config.SSP_CIDADE_COL: None,
            "NUM_BO": "BO-4",
            "VERSAO": 1,
            "ANO_BO": 2026,
        },
    ]
    if extra_rows:
        rows.extend(extra_rows)
    return pd.DataFrame(rows)


def test_clean_drops_invalid_rows():
    df = cleaner.clean(_fake_raw(), bbox=config.SP_BBOX)
    assert len(df) == 2
    assert set(df["crime_type"]) == {"furto", "roubo"}


def test_capital_uses_ibge_boundary_and_rejects_conflicting_city():
    template = _fake_raw().iloc[0].to_dict()
    raw = pd.DataFrame(
        [
            {**template, "NUM_BO": name, "LATITUDE": lat, "LONGITUDE": lng, "CIDADE": city}
            for name, lat, lng, city in (
                ("Parelheiros", -23.827, -46.727, "São Paulo"),
                ("Itaquera", -23.539, -46.455, "S.PAULO"),
                ("Brasilândia", -23.449, -46.689, "São Paulo/SP"),
                ("Butantã", -23.573, -46.709, None),
                ("Osasco", -23.532, -46.791, "S.PAULO"),
                ("Guarulhos", -23.454, -46.533, None),
                ("Cidade divergente", -23.55, -46.63, "OSASCO"),
            )
        ]
    )
    capital = cleaner.clean(raw)
    assert capital["bo_number"].tolist() == ["Parelheiros", "Itaquera", "Brasilândia", "Butantã"]
    assert capital.attrs["drop_reasons"]["geo_out_of_municipality"] == 3
    assert cleaner.summarize(capital)["municipality_ibge"] == "3550308"
    full = cleaner.clean(raw, heatmap_ready=False)
    assert (full["geo_quality"] == "out_of_municipality").sum() == 3
    unrestricted = cleaner.clean(raw, bbox=None)
    assert len(unrestricted) == len(raw)
    assert cleaner.summarize(unrestricted)["municipality_ibge"] is None


def test_period_mapping_from_hour():
    df = cleaner.clean(_fake_raw(), bbox=config.SP_BBOX)
    periods = dict(zip(df["bo_number"], df["period"]))
    assert periods["BO-1"] == "manha"
    assert periods["BO-2"] == "noite"


def test_neighborhood_normalization():
    df = cleaner.clean(_fake_raw(), bbox=config.SP_BBOX)
    assert "CENTRO" in df["neighborhood"].values  # trimmed + uppercased
    assert "PAULISTA" in df["neighborhood"].values


def test_summarize_shape():
    df = cleaner.clean(_fake_raw(), bbox=config.SP_BBOX)
    s = cleaner.summarize(df)
    assert s["total_incidents"] == 2
    assert s["by_crime_type"]["furto"] == 1
    assert s["by_crime_type"]["roubo"] == 1
    assert "bbox" in s


def test_clean_duplicate_bo():
    extra = [
        # mesma BO-1, duplicada (versão padrão da SSP gera N linhas por boletim)
        {
            config.SSP_LAT_COL: -23.5505,
            config.SSP_LNG_COL: -46.6333,
            config.SSP_RUBRICA_COL: "Furto (art. 155)",
            config.SSP_HORA_OCORRENCIA_COL: pd.Timestamp("2026-01-01 10:30:00"),
            config.SSP_PERIODO_COL: None,
            config.SSP_DATA_OCORRENCIA_COL: pd.Timestamp("2026-01-01"),
            config.SSP_BAIRRO_COL: "CENTRO",
            config.SSP_CIDADE_COL: "S.PAULO",
            "NUM_BO": "BO-1",
            "VERSAO": 1,
            "ANO_BO": 2026,
        },
    ]
    df_dedup = cleaner.clean(_fake_raw(extra), drop_duplicate_bo=True)
    df_keep = cleaner.clean(_fake_raw(extra), drop_duplicate_bo=False)
    assert len(df_dedup) == 2
    assert len(df_keep) == 3


def test_bo_keys_keep_latest_valid_version_and_each_missing_number():
    row = _fake_raw().iloc[0].to_dict()
    raw = pd.DataFrame(
        [
            row,
            {**row, "VERSAO": 2, "RUBRICA": "Roubo"},
            {**row, "VERSAO": 3, "LATITUDE": None},
            *[{**row, "NUM_BO": value} for value in (None, None, " ")],
        ]
    )
    data = cleaner.clean(raw)
    assert len(data) == 4
    assert data["event_id"].is_unique
    assert data["bo_number"].isna().sum() == 3
    assert data["crime_type"].iloc[0] == "roubo"


def test_risk_excludes_noncriminal_and_administrative_rubrics():
    row = _fake_raw().iloc[0].to_dict()
    rubrics = [
        "Perda/Extravio",
        "Outros não criminal",
        "Outros nao criminal",
        "Localização/Apreensão de veículo",
        "Entrega de objeto localizado/apreendido",
        None,
        pd.NA,
        "   ",
        "",
        "Estelionato",
        "Furto",
    ]
    raw = pd.DataFrame(
        [{**row, "NUM_BO": str(i), "RUBRICA": label} for i, label in enumerate(rubrics)]
    )
    all_rows = cleaner.clean(raw, heatmap_ready=False)
    assert len(all_rows) == len(raw)
    assert all_rows["crime_type_raw"].isna().sum() == 2
    data = cleaner.clean(raw)
    assert data["crime_type"].tolist() == ["outros", "furto"]
    assert data.attrs["drop_reasons"]["excluded_nature"] == 9
