# `pipeline/` — Workflow Python

> Componente Python do monorepo SAIFEN. Lê planilhas brutas da SSP-SP em
> `data/raw/*.xlsx`, gera artefatos KDE em `shared/heatmaps/*` consumidos
> pelos apps web/mobile, e (opcionalmente) sincroniza com o Supabase.

```
┌───────────────────────────┐
│  data/raw/*.xlsx          │  ←── SSP-SP (input bruto)
└─────────┬─────────────────┘
          │ loader
          ▼
┌───────────────────────────┐
│  saifen_pipeline.cleaner  │  filtros + categorias + dedup
└─────────┬─────────────────┘
          │
          ▼
┌───────────────────────────┐
│  data/processed/*.parquet │  ←── cache local (.gitignored)
└─────────┬─────────────────┘
          │ kde + exporter
          ▼
┌───────────────────────────┐
│  shared/heatmaps/*        │  ←── output versionado, lido por web+mobile
│  shared/summary.json      │
└─────────┬─────────────────┘
          │ (opcional)
          ▼
┌───────────────────────────┐
│  Supabase (PostGIS)       │  ←── push_to_supabase.py
└───────────────────────────┘
```

## Setup

```bash
cd pipeline/
python3 -m venv ../.venv && source ../.venv/bin/activate
pip install -e ".[notebooks,supabase]"     # pacote + extras
```

> Você pode também rodar `pip install -r requirements.txt` se preferir
> evitar instalação editável.

## CLI

`update` valida o SHA-256 da fonte, a versão do pipeline, os parâmetros e os
hashes dos artefatos publicados antes de reutilizar o resultado. Os apps
consomem os artefatos publicados em `shared/`.

```bash
python -m saifen_pipeline update      # fluxo completo
python -m saifen_pipeline ingest      # checksum + schema + manifest
python -m saifen_pipeline preprocess  # xlsx → parquet e resumo em data/processed/
python -m saifen_pipeline train       # --model kde|baseline|kriging
python -m saifen_pipeline evaluate --compare    # contagem, Scott e KDE em metros
python -m saifen_pipeline heatmap     # diagnóstico em data/processed/heatmaps/
python -m saifen_pipeline publish     # republica a última execução validada
```

Playbook para coding agents (checar XLSX → ingest → update kde → validar `shared/`):

[docs/agents/heatmap-pipeline.md](../docs/agents/heatmap-pipeline.md) · [AGENTS.md](../AGENTS.md)

Da raiz do monorepo:

```bash
./tools/run-pipeline.sh          # = update
./tools/run-pipeline.sh --force
npm run train
```

Equivalente sem `-m`:

```bash
python pipeline/scripts/run_pipeline.py
python pipeline/scripts/ingest.py
python pipeline/scripts/process_xlsx.py
python pipeline/scripts/generate_heatmap.py
```

## Critérios de seleção

O processo usa os microdados de 2026 de `SPDadosCriminais` ou
`CelularesSubtraidos`. A prioridade é de `SPDadosCriminais`, inclusive
quando a natureza vem em `RUBRICA`. O retângulo geográfico cobre parte da
Grande São Paulo e pode incluir municípios vizinhos.

O dataset de risco exclui natureza vazia, perda, extravio, registros
identificados como não criminais, localização e entrega de veículos ou
objetos e cumprimento de mandado. Também exclui as rubricas isoladas de
colisão, atropelamento e morte suspeita. A regra está em
[`EXCLUDED_NATURE`](saifen_pipeline/cleaner.py). `outros` reúne as demais
naturezas elegíveis além de furto e roubo. Para auditar os registros
originais, use `clean(..., heatmap_ready=False, drop_duplicate_bo=False)`.

Depois do filtro, o processo escolhe a maior versão elegível por número
de BO, com desempate pela ordem da planilha. Quando o número está
ausente, preserva cada linha. A mesma base alimenta as estatísticas, o
KDE e a carga de ocorrências no Supabase.

## Avaliação temporal

A grade fixa de São Paulo inclui células vazias. O treino usa os meses
anteriores, a validação usa o penúltimo mês e o teste usa o último. Para
bases mais curtas, o corte usa datas inteiras. Hit Rate@10% é a parcela
de ocorrências do período nas 10% de células com maior score. Para MAE e
RMSE, a quantidade estimada de ocorrências vem da taxa diária do treino.

Comparação reproduzida com `CelularesSubtraidos_2026.xlsx` de janeiro
a abril de 2026. Foram 48.342 ocorrências após limpeza, com 22.981
em janeiro e fevereiro para treino, 12.605 em março para validação e
12.756 em abril para teste.

| Modelo | Hit Rate@10% na validação | Hit Rate@10% no teste |
|---|---:|---:|
| Contagem por célula | 54,5% | 56,9% |
| KDE Scott | 48,2% | 51,2% |
| KDE 250 m | 54,2% | 56,1% |

`evaluate --compare` escolhe o candidato KDE pela validação e avalia esse
candidato, Scott e a contagem no teste. `update` usa 250 m por padrão.
O kernel métrico usa um índice espacial para avaliar vizinhos a até cinco
vezes a largura do kernel. O mapa representa a incidência observada de
BOs georreferenciados.

O JSON geral passou de 10.000 para 5.000 pontos (515.148 para 143.729
bytes, sem compressão, na mesma fonte). A exportação distribui pontos
entre células ocupadas e arredonda coordenadas para cinco casas decimais
e pesos para quatro. O limite de publicação é separado da amostra usada
no treino. `update --bandwidth scott` restaura a seleção de largura anterior.
Cada polígono da grade KDE corresponde ao centro onde o modelo calculou
a densidade. Os limites externos coincidem com a área da grade.

## Publicação opcional no Supabase

Na raiz, com as migrations aplicadas, instale `pip install -e 'pipeline[supabase]'`
e configure `SUPABASE_URL` e `SUPABASE_SERVICE_KEY` para o serviço local ou
remoto de destino. Gere o parquet e o mapa com `npm run train:force`
quando a cópia local estiver ausente ou desatualizada.

```bash
python pipeline/scripts/push_to_supabase.py
```

A carga valida o inventário, a origem e a quantidade de ocorrências antes
do envio. Aceita `--crimes-only` ou `--grid-only` para atualizar um único
conjunto. O parâmetro legado `--truncate` mantém o mesmo comportamento
transacional. O servidor recebe lotes privados de até mil linhas e só
substitui os BOs da SSP e a grade geral depois de receber todos os lotes.
Os relatos de pânico ficam preservados. Uma falha de validação desfaz toda
a troca. Em caso de falha de rede, repita o comando e confira o recibo
com `run_id`, `crimes` e `cells`. Novas cargas descartam envios incompletos
que tenham mais de um dia.

## Notebooks

```bash
jupyter lab pipeline/notebooks/
```

| notebook | propósito |
|----------|-----------|
| `01_exploracao.ipynb`  | primeiro contato com a base bruta, sanity checks |
| `02_limpeza.ipynb`     | roda `cleaner.clean()`, gera parquet |
| `03_kde_heatmap.ipynb` | KDE + visualização + export `shared/heatmaps/*` |

## Testes e CI

```bash
cd pipeline/
pip install -e ".[test]" ruff
ruff check .
ruff format --check .
pytest -q --cov=saifen_pipeline --cov-fail-under=70
```

- **pipeline-ci** (PR/push em `pipeline/**`): ruff + pytest + contrato JSON em `shared/schema/`. Não gera heatmap.
- **pipeline.yml** executa testes antes do treino KDE e confere o contrato do inventário gerado antes de publicar `shared/heatmaps/`, `shared/current_run.json` e `shared/summary.json` na `main`.

Behavior (sklearn) é pacote irmão: `cd pipeline/behavior && pytest -q`.

Playbook: [docs/agents/quality.md](../docs/agents/quality.md).

## Layout interno

```
pipeline/
├── pyproject.toml                       # pacote instalável (KDE / crimes)
├── requirements.txt                     # alternativa sem pip install -e
├── saifen_pipeline/                     # heatmap SSP-SP
├── behavior/                            # IMU → LR → model.json (irmão, sklearn)
├── scripts/
├── notebooks/
└── tests/
```

Reconhecimento comportamental (acelerômetro/giroscópio) **não** entra neste
pacote. Ver [behavior/README.md](behavior/README.md). `npm run train` na raiz
continua sendo só o KDE.

## Adicionando uma nova fonte de dados

1. Coloque o `.xlsx` em `data/raw/`.
2. Se a estrutura for igual à da SSP-SP, basta rodar `saifen-pipeline`.
3. Se for uma fonte nova:
   - Adicione um novo `loader_<fonte>.py` em `saifen_pipeline/`
   - Mapeie para o schema canônico de `cleaner.CLEAN_COLUMNS`
   - Adicione um teste em `tests/`
