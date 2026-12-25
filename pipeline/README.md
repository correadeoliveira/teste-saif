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
quando a natureza vem em `RUBRICA`. A publicação padrão cobre o **município de
São Paulo**. A CLI começa pelo envelope que inclui o extremo sul e testa as
coordenadas contra a [malha municipal simplificada do IBGE](https://servicodados.ibge.gov.br/api/v3/malhas/municipios/3550308?formato=application%2Fvnd.geo%2Bjson&qualidade=maxima)
de [São Paulo, código 3550308](https://www.ibge.gov.br/cidades-e-estados/sp/sao-paulo/historico.html).
Quando `CIDADE` está preenchida, ela também precisa indicar a capital.
O relatório separa registros fora do envelope (`geo_out_of_bbox`) e
divergências de município dentro do envelope (`geo_out_of_municipality`).
O contorno é simplificado e pode afetar pontos próximos às divisas.

O [GeoJSON do IBGE](saifen_pipeline/geo/3550308.geojson) faz parte do
pacote e o SHA-256 do arquivo entra na identificação da execução.
A reprodução local dispensa consultas externas. Para atualizar a malha,
substitua o arquivo pela resposta da mesma API em qualidade máxima,
confira se o envelope ainda a contém e rode os testes e `npm run train`.
Use `preprocess --no-bbox` para examinar os microdados sem o filtro municipal.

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

A grade de avaliação inclui as células que tocam o município, mesmo
vazias, para não inflar a taxa de acerto com regiões de outras cidades.
O treino usa os meses
anteriores, a validação usa o penúltimo mês e o teste usa o último. Para
bases mais curtas, o corte usa datas inteiras. Hit Rate@10% é a parcela
de ocorrências do período nas 10% de células com maior score. Para MAE e
RMSE, a quantidade estimada de ocorrências vem da taxa diária do treino.

Comparação reproduzida com `CelularesSubtraidos_2026.xlsx` de janeiro
a abril de 2026. Foram 41.731 ocorrências após limpeza, com 19.937
em janeiro e fevereiro para treino, 10.831 em março para validação e
10.963 em abril para teste. A avaliação cobre 3.459 células. Com a
mudança de território, os valores não são diretamente comparáveis
aos do recorte retangular anterior.

| Modelo | Hit Rate@10% na validação | Hit Rate@10% no teste |
|---|---:|---:|
| Contagem por célula | 58,0% | 59,7% |
| KDE Scott | 48,7% | 53,9% |
| KDE 250 m | 57,0% | 59,8% |

`evaluate --compare` escolhe o candidato KDE pela validação e avalia esse
candidato, Scott e a contagem no teste. `update` usa 250 m por padrão.
O kernel métrico usa um índice espacial para avaliar vizinhos a até cinco
vezes a largura do kernel. O mapa representa a incidência observada de
BOs georreferenciados.

Por padrão, o KDE usa todos os BOs elegíveis. `--sample-max` limita o
treino opcionalmente. A exportação exibe até 5.000 coordenadas distintas
no JSON geral. BOs coincidentes contribuem para o ajuste individualmente,
mas a coordenada aparece uma só vez. A seleção prioriza um ponto real por
célula ocupada, em grades progressivamente mais amplas quando o orçamento
é pequeno. Na fonte de janeiro a abril, as 2.074 células ocupadas de
0,0065° têm pelo menos um representante no JSON geral, inclusive em
Parelheiros. Coordenadas têm cinco casas decimais e pesos, quatro.
`meta.incident_count` informa o total de BOs elegíveis da fatia, `count`
informa quantos pontos o cliente recebe e `weight` é a densidade relativa
ao pico da fatia. Os pesos não devem ser somados para estimar o número de BOs.

## Grade para consulta local

O comando `update` com KDE publica a [grade compacta](../shared/README.md#heatmap_gridjson)
da fatia geral e a inclui no inventário verificado por SHA-256.
O cálculo ocorre na CLI a partir dos BOs, antes da redução para 5.000
pontos. A resolução padrão é de 200 × 200 células de aproximadamente
240 × 367 m. A grade e os pontos dividem os escores pelo pico avaliado
nas coordenadas de treino. A densidade entre observações pode superar
esse pico e é limitada a 1. A normalização é independente da quantidade
de pontos exibidos e da resolução escolhida.

O GeoJSON para PostGIS retém células com centro no município e densidade
relativa a partir de 0,001. O JSON compacto preserva também os pesos
menores. O campo `nearest_m` mede a distância aproximada entre cada centro
e o BO elegível mais próximo, na mesma projeção local usada pelo KDE.
O raio local de 500 m é independente do alcance computacional do kernel
de 250 m, truncado em cinco vezes sua largura. A máscara identifica
separadamente células fora do município e sem suporte do kernel.
Células nas divisas podem cruzar o contorno. A ausência de ponto ou
célula não garante ausência de ocorrências.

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
