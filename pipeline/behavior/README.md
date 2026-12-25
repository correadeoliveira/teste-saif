# `pipeline/behavior/` — IMU e análise de movimento

Pacote **irmão** de `saifen_pipeline` (KDE de crimes). Não misture os dois.
`npm run train` na raiz do monorepo continua sendo o heatmap KDE.

```bash
cd pipeline/behavior
make setup              # pip install -e ".[test]"  (sklearn só aqui)
make collect            # valida e importa os pares JSONL + manifesto
python -m behavior_pipeline train-motion --demo --bundle
```

## Movimento ao vivo e modelo da CLI

A análise automática usa uma [referência estatística local](../../mobile/src/services/motionReference.ts)
independente do modelo da CLI. Em repouso e em movimento, o app acumula
histogramas de aceleração dinâmica, variação da magnitude, jerk, periodicidade
e giro quando disponível. Com 15 janelas distintas por situação, compara o
sinal à mediana e à dispersão interquartil dos histogramas anteriores.
A distância é experimental e não representa probabilidade de identidade.
A cada 240 observações acumuladas numa situação, as contagens são reduzidas
pela metade. O resumo não contém sessões e não é entrada para treino.

## Modelo global e coletas opcionais

O uso habitual coletado em **GRAVAR E EXPORTAR → COLETAR USO HABITUAL** recebe o
rótulo `normal_presumed`. Uma coleta revisada pode receber `normal_reviewed`.
Use `atypical` para exemplos de desvio destinados à avaliação. O treinamento
separa participantes entre treino, calibração e teste. A simulação e o diagnóstico
usam o modelo global sem acessar o histórico pessoal. O treino deste
artefato ocorre somente na CLI.

O modelo 2.0 calcula média, desvio padrão e RMS das diferenças sucessivas da
magnitude da aceleração. Para perceber movimento com magnitude constante,
mede a energia média dos três eixos centrados e o RMS da derivada vetorial
da aceleração (jerk). A periodicidade usa o pico da autocorrelação vetorial
entre 250 e 1000 ms, atenuado em repouso. O RMS da velocidade angular é
opcional. O treino só inclui esse termo em contextos com dados de giroscópio
no treino e na calibração. A distância usa o termo em janelas com pelo menos
70% de leituras válidas de giroscópio. Cada contexto usa um centro, uma escala robusta
e um limite calibrado em capturas normais. Cada janela é comparada com as
referências e usa o menor desvio relativo ao limite. A mediana desses
desvios é o resultado da captura. Duas janelas válidas são suficientes
para produzir uma decisão. O resultado identifica a referência mais
frequente. A base fornecida no bundle é sintética, com os contextos
`stationary` e `walking`.

## Coleta e qualidade do sinal

O app registra cada amostra com o relógio nativo do sensor e grava o tempo
relativo em milissegundos. Quando o timestamp nativo falta, o app usa um
relógio monotônico e marca a origem. A versão 2 do manifesto identifica
sessões de aparelho e simulações. A aceleração, com gravidade, é expressa
em m/s². A velocidade angular é expressa em rad/s. Uma leitura anterior do
giroscópio só é associada se tiver até 60 ms de idade. Atrasos e ausência
de giroscópio aparecem como dados ausentes em `gyro_age_ms`.

No Android, a build própria inclui `HIGH_SAMPLING_RATE_SENSORS` para o
`expo-sensors` selecionar o modo de aquisição rápido. O intervalo solicitado
é de 15 ms porque o filtro nativo exige um intervalo estritamente maior que
o configurado. A taxa efetiva varia com o aparelho. A grade do modelo continua
em 50 Hz. No iOS, o intervalo solicitado é de 20 ms.

**GRAVAR E EXPORTAR** permite rever, exportar e excluir coletas experimentais.
Nas novas capturas, `expires_at` marca 30 dias após o fim da coleta. Ao abrir
a tela, o app remove os pares vencidos. Arquivos órfãos e manifestos temporários de
gravações interrompidas são removidos após 30 dias desde a última modificação.
Coletas legadas completas seguem disponíveis
para remoção manual. A análise normal mantém o sinal em memória. Ao mudar
de aba ou suspender o app, uma captura em andamento é descartada.

O evento local `imu_analysis` inclui versão e origem da referência, tempo
de inferência, quantidade de janelas, qualidade agregada e, conforme o resultado,
contexto e desvio ou motivo do descarte. O evento `imu_discard` indica
cancelamento, interrupção, sensor indisponível ou coleta vazia. Coletas sem
amostras são descartadas antes da gravação. O treino contabiliza arquivos
vazios anteriores em `exclusions.empty_capture` antes de verificar duplicatas.
Os logs omitem identificadores,
caminhos e amostras brutas.

O manifesto contém cadência efetiva, p50 dos intervalos, p95 de jitter,
jitter de entrega, lacunas, sequência, timestamps duplicados e fora de
ordem, cobertura do giroscópio e amplitude de movimento. O importador
recalcula a qualidade, confere as unidades e a contagem de amostras e
registra o SHA-256 do JSONL. Ele mantém o primeiro par publicado para um
mesmo pseudônimo e ID de sessão. Repetir a importação do mesmo par é seguro.

### Importar uma coleta rotulada

Em **GRAVAR E EXPORTAR**, exporte o JSONL e o manifesto da mesma sessão. Separe
as exportações por participante, condição da coleta e tipo de movimento.
Use o mesmo pseudônimo para a mesma pessoa em todos os aparelhos usados
no estudo. O identificador serve à divisão offline da avaliação. A opção
`--motion-context` registra o contexto no primeiro import. `--motion-label`
permite fornecer o rótulo quando ele ainda precisa de revisão.

```bash
python scripts/ingest_device_export.py \
  --src ../../data/behavior/incoming/participante-01-caminhada \
  --subject-id p01 --motion-label normal_presumed --motion-context walking
python -m behavior_pipeline train-motion --raw-dir ../../data/behavior/raw
```

Os contextos aceitos são `stationary`, `walking`, `stairs`, `running`,
`vehicle` e `other`. Para o treino real, use capturas v2 com rótulo e
contexto, de pelo menos três participantes. Um contexto precisa ter
janelas normais nos grupos de treino e calibração para ganhar referência.
O relatório de teste conta cada sessão uma vez. Registra alertas em capturas
normais, detecção em capturas atípicas e abstenção de cada grupo, com cortes
por contexto anotado e plataforma. As taxas de alerta e detecção usam o total
de sessões com decisão em cada grupo. O JSON agregado fica em
`data/behavior/processed/`. Para publicar, `--bundle` exige pelo menos uma
sessão normal de teste com decisão em cada contexto treinado. O relatório
identifica os contextos sem essa evidência em `contexts_without_scored_test`.
Esse critério mede cobertura mínima. A qualidade em uso real exige avaliação
com capturas de aparelho.

O CI treina a demonstração e roda a inferência TypeScript no mesmo checkout
com sinais sintéticos gerados pelo Python. A paridade compara estado, contexto,
contagem e desvio para caminhada com e sem giroscópio, rotação e sinal zerado.

### Janelas de treino e inferência

O Python e o TypeScript separam os trechos em mudanças de relógio, recuos
no tempo e lacunas acima de 100 ms a 50 Hz. A reamostragem exige que cada
janela tenha pelo menos 70% de amostras observadas. Janelas com todos os eixos
do acelerômetro zerados são descartadas. Um payload repetido em sessões elegíveis bloqueia o treino
para evitar duplicação entre os grupos.

As tabelas Parquet preservam o início relativo de cada janela, a quantidade
de amostras observadas, a versão da captura, o hash do JSONL, a origem do
rótulo e o contexto de movimento. A regressão usa as features listadas em
`FEATURE_NAMES`.

## Regressão logística legada

`make generate-demo`, `make preprocess`, `make train`, `make evaluate`
e `make export-model` reproduzem o experimento `genuine/impostor`. Na
importação desse fluxo use `--label` para indicar o rótulo. Para arquivos
legados de unidade desconhecida use `--legacy-acceleration-unit`. O
`audit-captures --by-subject` inspeciona a elegibilidade nesse fluxo.

O modo padrão usa sessões sintéticas rotuladas e agrupa janelas pela sessão
de cada participante. O limiar é calibrado na mediana dos scores das
sessões de validação. FAR é a fração de sessões impostoras aceitas e FRR
é a fração de sessões genuínas rejeitadas.

O treino demonstrativo compara o modelo completo com uma versão de oito
features do acelerômetro, selecionadas pelo peso dos coeficientes no treino. A versão
compacta é usada quando FAR e FRR não sobem e AUC não cai na validação por
sessão. Use `train --full-features` pela CLI para forçar o modelo completo.

`export-model` valida o modelo, gera uma fixture sintética determinística
e grava o mesmo artefato em `shared/behavior/model.json` e no bundle Expo.
As métricas versionadas medem uma demonstração sintética.

Para uma base real autorizada, use `train --by-subject` e
`evaluate --by-subject` pela CLI. Cada participante aparece em um só grupo.
O modo real preserva o conjunto completo de features, exclui simulações,
exige ambas as classes em cada grupo e
grava modelo e métricas em `data/behavior/processed/`.
