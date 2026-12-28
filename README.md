# SAIFEN

Sistema de análise de risco urbano: microdados SSP-SP viram heatmap KDE estático; web e mobile só consomem. Treino **não** roda no app.

```
data/raw/*.xlsx  →  pipeline (Python)  →  shared/heatmaps/*.json
                                            ├─ src/    (React/Vite + Leaflet)
                                            ├─ web/    (HTML/JS + Leaflet)
                                            └─ mobile/ (Expo)
                     supabase/ (PostGIS, opcional: RPC + pânico)
```

## Desenvolvimento diário do app completo

Na branch `develop`, rode `npm run dev:local` e abra [SAIFEN DEV](http://127.0.0.1:5174/). Para testar, use `npm run dev:check` e `npm run dev:ui` em outro terminal. Para o iPhone, use `npm run dev:iphone`. Veja [como trabalhar com o Codex e promover uma mudança](docs/agents/development.md).

## Piloto com conta

A consulta de pontos de apoio é preventiva. A sincronização exige convite. Para testar, use os emuladores com dados fictícios e siga o [guia do piloto](docs/production/operacao.md).

A entrada web isolada em [`src/pilot`](src/pilot/) reúne cadastro e login por e-mail e Google, mapa de apoio de São Paulo e sincronização do resumo cifrado de movimento e preferências. O comando `npm run pilot` usa emuladores locais, onde também é possível simular Apple. A Apple fica desligada no pacote de lançamento. Confira os [pré-requisitos, limites e testes](docs/production/README.md) antes de rodar. A instalação Expo, o build web habitual e as migrações existentes continuam separados.

## Layout

| Pasta | Papel |
|-------|--------|
| [`pipeline/`](pipeline/README.md) | CLI KDE + pacote irmão IMU (`pipeline/behavior/`) |
| [`shared/`](shared/README.md) | Contrato versionado (JSON do heatmap e `model.json`) |
| [`src/` e `web/`](web/README.md) | Clientes React/Vite e HTML/JS com loader compartilhado |
| [`mobile/`](mobile/README.md) | App Expo (mapa, pânico, zona, IMU) |
| [`supabase/`](supabase/README.md) | Migrations PostGIS + RPCs |
| [`data/`](data/README.md) | Planilhas SSP (não misturar com RES 160) |
| [`tools/`](tools/README.md) | `dev-web.sh`, `run-pipeline.sh` |

## Como rodar

**Web** (Node 22):

```bash
npm ci
npm run dev                  # React em http://localhost:5173/
./tools/dev-web.sh            # HTML/JS em http://127.0.0.1:8000/web/
```

**Pipeline KDE** (Node não treina):

```bash
source .venv/bin/activate
export PYTHONPATH="$PWD/pipeline"
npm run train               # ou ./tools/run-pipeline.sh
```

**Mobile** (Node 22 a partir de 22.13, Expo Go):

```bash
nvm use 22 && npm ci
cd mobile && npm ci && npx expo start --go --lan
```

Detalhes: [`mobile/README.md`](mobile/README.md). Background GPS precisa de build EAS.

## Arquitetura em execução

O pipeline Python publica o heatmap e o resumo depois de validar os
artefatos. Os clientes web compartilham o loader em `shared/web/` e exibem
a fatia carregada. No Expo, **Mapa** reúne o KDE, o GPS e a zona de risco.
O Metro inclui os dados publicados ao iniciar. A mesma barra dá acesso a
**Apoio**, **Dados** e **Sensores**. A análise de movimento começa ao abrir
o app e continua entre abas. Na versão própria para iPhone, **Aprender em
segundo plano** permite incorporar intervalos de acelerômetro coletados
pelo iOS enquanto outros apps estão abertos. O sistema controla os prazos
de processamento. No Expo Go, mantenha o SAIFEN em primeiro plano.

O app presume que o uso habitual seja do dono do aparelho. Sem cadastro
ou perfil no servidor, calibra uma referência estatística em dois contextos,
repouso e movimento. A referência contém histogramas e, se a coleta em segundo
plano estiver ativa, um marcador de processamento e o prazo da solicitação. Em **Sensores**, é possível desligar a memória e apagar o resumo.
O SAIFEN salva sinal bruto apenas na gravação manual. Em segundo plano,
o próprio iOS pode manter as amostras temporárias por até três dias. O modelo sintético atende à
simulação explícita. O treino de ML continua na CLI.

O envio de relatos internos usa uma fila local e identificadores de
deduplicação, sem sessão de autenticação. Para habilitá-lo, aplique
as [migrations](supabase/README.md) antes de atualizar o cliente.

A base municipal inclui 41.731 boletins de celulares subtraídos de janeiro a
abril de 2026. O heatmap mostra incidência relativa no município de São Paulo.
O [guia das camadas urbanas](shared/mobility/README.md) descreve o recorte,
os 96 distritos, a iluminação, as paradas, os pontos de apoio, as viagens
a pé da Pesquisa OD, as contagens de 2026 em pontes e estações e as rotas a pé. Consulte a [avaliação temporal](pipeline/README.md)
e o [guia da interface CRT](DESIGN.md).

## Qualidade

O que rodar localmente e o que o CI exige: **[`docs/agents/quality.md`](docs/agents/quality.md)**.

Índice para coding agents: [`AGENTS.md`](AGENTS.md).
