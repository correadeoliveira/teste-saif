# Playbook de qualidade

Rode os checks na raiz do monorepo, salvo quando indicado. As suites Python
usam fixtures e validam os JSON versionados em `shared/`.

## Web

Use Node 22. O CI valida os clientes React/Vite e HTML/JS.

```bash
npm ci
node tools/check-web-imports.mjs
python -m pip install 'shapely>=2,<3'
python -m unittest tools.lighting_test tools.footfall.test_footfall \
  tools.walk_od.test_walk_od tools.station_flow.test_station_flow tools.counts_sp.test_counts
npm test
npm run build
python -m pip install playwright==1.60.0
python -m playwright install chromium webkit
python web/test/smoke.py
node tools/build-mobile-map.mjs
python web/test/embedded_map.py
```

O teste em Chromium roda o preview Vite e o servidor do HTML/JS com respostas
de rede simuladas. O [guia do Playwright](https://playwright.dev/python/docs/browsers)
mostra como instalar dependências do navegador no Linux. O teste embarcado usa
WebKit e Chromium com uma ponte nativa simulada. Verifica GPS, troca de abas,
filtros, questionário e áreas de toque sem acessar a rede. Confere a presença
de calor em Pirituba, Itaquera e Parelheiros, as cores de cada camada, as áreas sem amostra,
as contagens em pontes, a consulta de estações e o
consentimento antes das consultas ao serviço de rotas. Também valida o
desvio por uma parada, a troca dos caminhos sem reenvio e a falha de rede. A resposta de
referência e a origem das camadas estão no [guia municipal](../../shared/mobility/README.md).

## Mobile

Instale também as dependências da raiz com `npm ci` para o Metro gerar
o mapa embarcado. Em `mobile/`, use Node 22 (mínimo 22.13).

```bash
npm ci
npm run typecheck
npm test
npm run test:parity
npm run lint
npx --yes expo-doctor@1.21.9
npx expo export --platform ios --platform android --output-dir /tmp/saifen-expo-export
```

A paridade compara a fixture sintética Python com as features e o score
no TypeScript e verifica que o pacote Expo usa o modelo de `shared/`.
O fluxo automático tem testes próprios de interrupção, sinal insuficiente,
calibração, persistência, reabertura e exclusão. No iPhone físico, confira
se a análise ao vivo continua entre abas, pausa ao bloquear e reaparece
com a memória local ativada. Verifique também a permissão de localização
e o marcador de GPS sobre a camada HEAT.

### Core Motion no iOS

Em `mobile/`, `npm run test:motion-native` compila o cálculo Swift e o
compara ao TypeScript com dados sintéticos. Exige `swiftc`. O job macOS
também checa a integração do leitor com o SDK iOS. A compilação do app e
o teste em aparelho físico continuam necessários para validar o gravador.

1. Abra uma build própria no iPhone. Confira que a coleta em segundo plano
   começa desligada e que negar Movimento mantém a tela utilizável.
2. Ative a coleta, confira o prazo solicitado, use outro app por cinco
   minutos movimentando o aparelho e volte. Confira os intervalos aceitos
   e o indicador de leituras pendentes. Aguarde até quatro minutos.
3. Troque de aba e volte. O mesmo trecho histórico não deve entrar de novo.
   Confira a retomada após bloquear, revogar a permissão e reabrir o app.
4. Desligue a coleta ou apague a referência. Reabra e confirme que a coleta
   permanece desligada. Verifique que nenhuma gravação manual foi criada.

## Pipelines

```bash
cd pipeline
pip install -e ".[test]" ruff
ruff check .
ruff format --check .
pytest -q --cov=saifen_pipeline --cov-fail-under=70
```

O teste de publicação roda o CLI com uma planilha pequena e valida
repetição, reparo de arquivo ausente, remoção de fatias obsoletas e
recuperação após falha. Rode os checks de IMU em `pipeline/behavior/`:

```bash
pip install -e ".[test]" ruff
ruff check --select E,F .
pytest -q
```

O runner IMU regenera os dois modelos de demonstração e verifica a paridade
TypeScript sobre as fixtures recém-geradas no mesmo job. A cobertura inclui
rotação, ausência de giroscópio, sinal zerado e importação de coletas vazias.
A exportação Expo valida os bundles. Cadência real, permissões e alertas
em segundo plano requerem uma rodada separada em aparelho físico.

## Supabase

```bash
python3 supabase/tests/check_sql.py
```

O [CI SQL](../../.github/workflows/supabase-ci.yml) também executa as
migrations e os testes de permissões, publicação atômica e reenvios.
No PostGIS temporário, duas chamadas simultâneas para o mesmo evento
devem devolver um único recibo. Para eventos distintos do mesmo aparelho,
uma das duas deve receber `rate_limited`. As migrations de staging e
produção rodam pelo workflow manual do repositório.

## Publicação e diagnóstico

O [playbook de heatmap](heatmap-pipeline.md) descreve critérios de
publicação, reprocessamento e recuperação. Os pipelines emitem eventos
JSON com ID de execução, etapa, resultado e duração. Os clientes registram
operações, fontes de dados e contagens agregadas no console local.
