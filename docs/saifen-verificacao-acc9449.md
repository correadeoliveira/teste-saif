# SAIFEN · Verificação de controles existentes

**Versão** [`main` em `acc9449`](https://github.com/correadeoliveira/teste-saif/commit/acc9449fe360aabf7572fc8f3a97892d6ac864bd)

**Ambiente** Cópia temporária dos arquivos versionados, com dependências já instaladas, Node 22.23.3 e Playwright 1.60.0.

O objetivo foi confirmar os comportamentos cobertos pelos testes de regressão do SAIFEN. Não houve execução do ARTEX, teste de intrusão, acesso ao banco de produção ou coleta de dados de usuários. Uma suíte aprovada não demonstra ausência de vulnerabilidades.

## Resultados desta execução

| Verificação | Resultado |
|---|---|
| Suíte web completa | 46 de 46 testes passaram |
| Suíte dos serviços mobile | 92 de 92 testes passaram |
| Build web e empacotamento do mapa | Concluídos |
| Fluxos web no Chromium | HTML, desenvolvimento e prévia de produção passaram |
| Documento do Expo com ponte nativa simulada | WebKit e Chromium passaram |
| Verificação estática do contrato SQL | Passou |

Os 138 testes incluem funcionalidades gerais. A tabela abaixo destaca os controles de acesso e privacidade cobertos por parte desses testes.

## O que foi verificado

| Área | Comportamento observado nos testes | Evidência |
|---|---|---|
| Sensores | O histórico não ativa o gravador sem consentimento. Revogar a permissão interrompe a leitura e a renovação. | [Histórico de movimento](https://github.com/correadeoliveira/teste-saif/blob/acc9449fe360aabf7572fc8f3a97892d6ac864bd/mobile/src/services/motionHistory.test.ts) |
| Referência pessoal | O resumo usado na reabertura contém contagens e versão. O teste exclui eixos brutos, horários, GPS e identificadores desse resumo. | [Calibração](https://github.com/correadeoliveira/teste-saif/blob/acc9449fe360aabf7572fc8f3a97892d6ac864bd/mobile/src/services/calibration.test.ts) |
| Localização | Quando a permissão é negada, o serviço não fornece coordenadas aos consumidores de GPS. | [Localização](https://github.com/correadeoliveira/teste-saif/blob/acc9449fe360aabf7572fc8f3a97892d6ac864bd/mobile/src/services/location.test.ts) |
| Ponte entre o mapa e o aplicativo | O código rejeita mensagens fora do contrato e restringe os links de fontes. A exportação remove o arquivo temporário mesmo se o compartilhamento falhar. | [Ponte do mapa](https://github.com/correadeoliveira/teste-saif/blob/acc9449fe360aabf7572fc8f3a97892d6ac864bd/mobile/src/services/mapBridge.test.ts) |
| Questionário | A exportação considera as respostas visíveis e não inclui dados extras de identificação nos casos testados. | [Exportação](https://github.com/correadeoliveira/teste-saif/blob/acc9449fe360aabf7572fc8f3a97892d6ac864bd/web/test/behavior-profile.test.mjs) |
| Rotas | Na simulação da WebView, marcar saída e destino não consulta o roteador até a confirmação. Os testes inspecionam as requisições simuladas. | [Mapa do Expo](https://github.com/correadeoliveira/teste-saif/blob/acc9449fe360aabf7572fc8f3a97892d6ac864bd/web/test/embedded_map.py) |
| Conteúdo público | O contrato de arquivos públicos exclui o GeoJSON de ocorrências individuais e o arquivo de modelo avaliados. Os nomes de pontos são tratados como texto. | [Arquivos](https://github.com/correadeoliveira/teste-saif/blob/acc9449fe360aabf7572fc8f3a97892d6ac864bd/web/test/public-files.test.mjs) e [marcadores](https://github.com/correadeoliveira/teste-saif/blob/acc9449fe360aabf7572fc8f3a97892d6ac864bd/web/test/points.test.mjs) |
| Relatos | Os testes verificam coordenadas inválidas, identificador do aparelho, limite de envio e reenvios após falha de rede. | [Relatos](https://github.com/correadeoliveira/teste-saif/blob/acc9449fe360aabf7572fc8f3a97892d6ac864bd/mobile/src/services/crimes.test.ts) |

## Banco de dados

O [contrato SQL estático](https://github.com/correadeoliveira/teste-saif/blob/acc9449fe360aabf7572fc8f3a97892d6ac864bd/supabase/tests/check_sql.py) passou na versão atual. Os testes de permissões, publicação e concorrência em PostGIS passaram na [execução anterior do GitHub Actions](https://github.com/correadeoliveira/teste-saif/actions/runs/51849341818/job/160298246545), no commit `190f504`. Nenhum dos arquivos dessa suíte, das migrações ou dos contratos usados por ela mudou entre os dois commits. Não havia um ambiente PostGIS local para repetir os testes de banco nesta rodada.

## Limites da verificação

As verificações mobile usam dados sintéticos e serviços simulados. Não exercitam o sistema operacional de um iPhone físico nem a configuração de um ambiente publicado. Para validar permissões e persistência reais em uma build própria, o projeto mantém um [roteiro de verificação no iOS](https://github.com/correadeoliveira/teste-saif/blob/acc9449fe360aabf7572fc8f3a97892d6ac864bd/docs/agents/quality.md#core-motion-no-ios).
