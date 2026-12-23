# `supabase/` — Banco de dados PostgreSQL + PostGIS

> Schema e migrations do SAIFEN, aplicados via
> [Supabase CLI](https://supabase.com/docs/guides/local-development).
>
> **Status:** schema versionado. Sem projeto cloud
> obrigatório — web e mobile caem nos JSON de `shared/heatmaps/`. Pânico e
> zona crítica usam RPCs quando `EXPO_PUBLIC_SUPABASE_*` está definido.

## Estrutura

```
supabase/
├── config.toml
├── migrations/
│   ├── 20260621000001_enable_postgis.sql
│   ├── 20260621000002_create_crimes.sql
│   ├── 20260621000003_create_heatmap_grid.sql
│   ├── 20260621000004_create_views_and_rpcs.sql
│   ├── 20260621000005_create_behavior_profiles.sql
│   ├── 20260621000006_report_crime_and_zone_risk.sql
│   ├── 20261117000001_serialize_reports_by_device.sql
│   ├── 20261222000001_private_reports.sql
│   └── 20261222000002_publish_ssp.sql
├── tests/
│   ├── check_sql.py              # contrato estático
│   ├── roles.sql                 # roles no Postgres temporário
│   ├── rpcs.sql                  # RPCs e permissões
│   ├── publication.sql           # carga transacional
│   └── check_concurrent_reports.py
├── seed.sql
└── functions/
```

## Provisionamento

### Opção A — Cloud Supabase (recomendado para MVP)

1. Crie um projeto em [supabase.com](https://supabase.com).
2. Habilite extensão PostGIS no painel SQL.
3. Aplique as migrations manualmente no SQL Editor (cole conteúdo de
   cada arquivo em `migrations/` em ordem) **ou** instale o CLI e rode:

```bash
brew install supabase/tap/supabase
supabase link --project-ref <ref>
supabase db push
```

4. Crie um `.env` na raiz do monorepo:

```bash
# .env (NÃO commitar)
SUPABASE_URL=https://xxxxxxxxxxxxxx.supabase.co
SUPABASE_SERVICE_KEY=eyJhbGciOiJIUzI1...   # service_role (apenas pipeline)
SUPABASE_ANON_KEY=eyJhbGciOiJIUzI1...      # anon (web/mobile)
```

5. Popule o banco:

```bash
pip install -e 'pipeline[supabase]'
python pipeline/scripts/push_to_supabase.py
```

### Opção B — Supabase local (Docker)

```bash
supabase start             # sobe Postgres + Studio em localhost
supabase db reset          # aplica migrations + seed.sql
```

## Acesso do aplicativo

Aplique todas as migrations em ordem **antes de distribuir o cliente novo**.
O aplicativo funciona sem conta ou sessão de autenticação. O cliente usa
a chave pública. A chave de serviço pertence apenas à CLI de publicação.

| RPC | Contrato |
| --- | --- |
| `get_heatmap_grid(type)` | Grade pública de densidade em GeoJSON. A publicação padrão atualiza a camada geral `all`. |
| `get_summary()` | Contagens e intervalo das ocorrências sem relatos privados. |
| `zone_risk(lat,lng,m)` | Conta ocorrências históricas dentro do raio de 50 a 2.000 m e consulta a grade em 80 m. Retorna `unknown` sem dados. |
| `report_crime(lat,lng,type,device,event,occurred_at)` | Relato interno do app. Os últimos dois argumentos são opcionais para clientes antigos. |
| `nearby_crimes(lat,lng,m)` | Dados individuais, acesso restrito ao serviço. |

Os papéis `anon` e `authenticated` não podem consultar ou alterar
`crimes`, `pipeline_runs` ou os antigos `behavior_profiles` diretamente.
A tabela de perfis permanece fechada para preservar os dados legados.
O app não mantém cadastro de perfil nem envia IMU a esse banco.
Os clientes têm leitura da grade agregada e permissão para as RPCs
públicas. Os relatos de pânico ficam fora da avaliação pública da zona e do resumo.

### Relatos e reenvios

`p_device_id` é uma chave local de instalação para controle de frequência.
O cliente escolhe esse valor, que não autentica uma pessoa.
O banco serializa os envios por aparelho. Ao repetir o par
`p_device_id` e `p_event_id`, devolve o recibo original com `duplicate: true`.
Um evento novo dentro de 120 segundos retorna `rate_limited` e
`retry_after_sec`. A espera é medida pela ingestão no servidor.
O período do relato usa `p_occurred_at` em São Paulo, inclusive depois
de uma queda de rede. Horas futuras são ajustadas à hora de recepção.

### Publicação

A CLI usa `begin_ssp_publication`, `stage_ssp_batch` e `publish_ssp`
com `service_role`. Os lotes ficam no schema privado `ssp_private`.
A troca da base SSP e da grade é atômica e preserva os relatos do app.
Um conjunto incompleto, duplicado ou inválido não substitui o anterior.
Veja o [procedimento da CLI](../pipeline/README.md#publicação-opcional-no-supabase).

## Testes SQL

O check estático pode ser rodado com `python3 supabase/tests/check_sql.py`.
O CI também aplica as migrations em PostgreSQL 15 com PostGIS temporário e
executa `rpcs.sql`, `publication.sql` e `check_concurrent_reports.py`.
Para repetir localmente, aponte `psql` para um banco descartável e siga os
comandos do [workflow](../.github/workflows/supabase-ci.yml).

## Re-deploy de migrations via CI

Veja `.github/workflows/supabase-migrate.yml` — disparo manual
(`workflow_dispatch`). O seed de desenvolvimento é restrito a staging.
