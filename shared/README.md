# `shared/` — Artefatos gerados (pipeline → apps)

> Interface versionada entre o pipeline Python e os clientes JS/TS.
> Os clientes web compartilham o loader em `web/` dentro desta pasta.

## Conteúdo

```
shared/
├── schema/                      # JSON Schema (CI) — não quebrar sem bump
│   ├── heatmap_points.schema.json
│   ├── current_run.schema.json
│   └── behavior_model.schema.json
├── summary.json
├── current_run.json
├── heatmaps/
├── web/                         # loader e telemetria do heatmap
├── runs/<run_id>/               # gitignored
└── behavior/
```

### `behavior/motion_model.json`

Referência stateless usada no app. O contrato tem `type: motion_baseline`,
`version: 2.0.0`, `evaluation_mode`, configuração de janela, `feature_names`
e `contexts`. Cada contexto possui vetores `center` e `scale` na ordem das
seis features do acelerômetro e um `threshold` de distância. O campo opcional
`gyro_rms` traz o centro e a escala do RMS do giroscópio, aplicado quando a
janela tem pelo menos 70% de cobertura. O app também lê o formato 1.0.0 com
três features de magnitude. O `evaluation_mode` registra se a
referência vem de simulação ou de uso habitual capturado. O CLI gera a
cópia mobile e `motion_parity_fixture.json` com amostras sintéticas e resultados
esperados com e sem giroscópio, em rotação e em sinal zerado.

### `behavior/model.json`

Contrato da regressão logística legada.

```json
{
  "version": "1.2.0",
  "type": "logistic_regression",
  "feature_names": ["ax_mean", "...", "sma_accel"],
  "scaler": { "mean": [], "scale": [] },
  "coef": [],
  "intercept": 0,
  "threshold": 0.5,
  "window_ms": 2000,
  "overlap": 0.5,
  "sample_rate_hz": 50,
  "label_positive": "genuine"
}
```

Gerado por `make -C pipeline/behavior export-model`. O heatmap KDE **não** escreve nesta pasta.
`feature_names` pode conter um subconjunto das features conhecidas pelo
cliente. Os vetores `scaler.mean`, `scaler.scale` e `coef` seguem a ordem
e o tamanho dessa lista.

### Capturas IMU para treino

O app exporta um par local `<sessão>.jsonl` e `<sessão>.meta.json`. O contrato
v2 usa `t` para o tempo relativo em ms, `ax/ay/az` em m/s² e `gx/gy/gz`
em rad/s. `seq` preserva a ordem de aquisição, `clock` indica a origem de
tempo, `delivery_ms` mede a entrega ao JavaScript e `gyro_age_ms` informa
a idade da leitura associada. `gyro_age_ms: null` indica que nenhum valor
válido foi associado. O manifesto documenta origem, unidades e qualidade
da sessão. `motion_label` registra `normal_presumed`, `normal_reviewed`
ou `atypical`. `motion_context` registra o contexto de uso de uma sessão
anotada. O importador calcula o SHA-256 para rastrear cada janela até seu
JSONL. Consulte a [coleta IMU](../pipeline/behavior/README.md).

## Contratos (não quebre sem bump de versão)

### `current_run.json`

O manifesto identifica a execução publicada e inclui `artifacts`, que
mapeia cada caminho relativo a `shared/` para seu SHA-256. O manifesto é
trocado depois dos arquivos inventariados. As fatias opcionais ausentes
usam fallback no cliente. Manifestos anteriores ao inventário continuam
legíveis e são substituídos no primeiro `update` com a versão atual.

### `heatmap_points.json` / `heatmap_points__<type>.json`

```json
{
  "meta":   { "generator": "saifen_pipeline", "generated_at": "...", "version": "0.5.0",
              "crime_type": "all|furto|roubo|outros", "period": "all|..." },
  "count":  5000,
  "points": [[lat, lng, weight∈[0,1]], ...]
}
```

Os pesos das fatias são relativos ao próprio recorte. A seleção múltipla
no mapa mostra o máximo por coordenada, identificado como composição.
A quantidade de pontos é o tamanho da amostra de visualização.

### `heatmap_grid.geojson`

```json
{
  "type": "FeatureCollection",
  "bbox": [min_lng, min_lat, max_lng, max_lat],
  "metadata": { "grid_size": 200, "n_points": 48342, "bandwidth": 250.0 },
  "features": [
    { "type": "Feature",
      "properties": { "density": 0.87 },
      "geometry": { "type": "Polygon", "coordinates": [[[lng,lat], ...]] } }
  ]
}
```

### `summary.json`

```json
{
  "meta": { ... },
  "total_incidents": 48342,
  "by_crime_type": { "furto": 28533, "roubo": 19101, "outros": 708 },
  "by_period":     { "manha": ..., "tarde": ..., "noite": ..., "madrugada": ... },
  "top_neighborhoods": { "PINHEIROS": 2043, ... },
  "top_phone_brands": { "Apple": 23838, ... },
  "date_range": { "min": "...", "max": "..." },
  "bbox": [...]
}
```

## Como esses arquivos são produzidos

```
pipeline/saifen_pipeline/exporter.py
    ├── write_heatmap_points()   → heatmap_points*.json
    ├── write_heatmap_grid()     → heatmap_grid.geojson
    ├── write_crimes_geojson()   → crimes.geojson
    └── write_summary()          → summary.json
```

## Quem consome

| arquivo              | web                                  | mobile                          | supabase            |
|----------------------|--------------------------------------|---------------------------------|---------------------|
| `heatmap_points*`    | `HeatmapLoader.js`                   | `services/heatmap.ts` (fallback)| —                   |
| `heatmap_grid.geojson` | (futuro Mapbox)                    | (futuro Mapbox)                 | `heatmap_grid` table|
| `crimes.geojson`     | (debug)                              | (debug)                         | `crimes` table      |
| `summary.json`       | `BootScreen.js` + `App._renderDataSourceInfo` | TBD                  | RPC `get_summary()` |

## Zona crítica e pânico (app ↔ SQL)

Classificação `low / medium / high / critical` (densidade KDE + contagem de BOs no raio):

- Cliente: `mobile/src/services/zone.ts` (`classifyZone`)
- Banco: RPC `zone_risk` (migration 006). Raio default 250 m, clamp `[50, 2000]`.
- Relato: RPC `report_crime` (device_id obrigatório, 1 BO / 2 min). Offline: fila em `crimes.ts`.

Não alterar limiares num lado só. Testes: `mobile/src/services/zone.test.ts` e `supabase/tests/rpcs.sql`.

O CI (`pipeline-ci`) valida os JSON commitados contra `shared/schema/` — não precisa re-treinar o KDE.
