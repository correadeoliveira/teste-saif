# `mobile/` — App Expo (React Native)

> Cliente mobile do SAIFEN. Reaproveita todos os artefatos KDE de
> `shared/heatmaps/` e usa Supabase para registrar relatos internos
> a partir do GPS do dispositivo.
>
> **Status:** Expo SDK 58 (managed). Pânico e alerta de
> zona crítica já estão no app. Background location exige build EAS
> (`eas.json` perfil `preview`) — no Expo Go o GPS fica só em foreground.

## Node

Use **Node 22.13 ou superior da série 22**, como no CI. Há `.nvmrc` na raiz e em `mobile/`.

```bash
nvm use        # ou: nvm use 22
node -v        # esperado: v22.13+ (ex.: v22.23.x)
```

## Setup

```bash
nvm use 22
npm ci                                 # na raiz, para o mapa React
cd mobile/
npm ci                                 # lockfile: package-lock.json
npx expo install --check               # verifica as versões sem alterar o lockfile
```

## Rodar em desenvolvimento (iPhone físico)

Use o **Expo Go** compatível com o SDK do projeto. A URL `exp://…` abre
o app no Expo Go. Para o teste local, conecte o iPhone e o Mac ao mesmo Wi-Fi.

### 1. Mac

```bash
cd mobile
nvm use 22
npx expo start --go --lan
```

O terminal mostra um QR code e uma URL no formato:

```
exp://192.168.x.x:8081
```

Se a rede Wi-Fi bloquear a comunicação entre os aparelhos, use um túnel:

```bash
npx expo start --go --tunnel
```

### 2. iPhone — abrir no Expo Go

1. Instale o [Expo Go](https://apps.apple.com/br/app/expo-go/id982107779) e abra-o uma vez.
2. Leia o QR do terminal com a Câmera do iOS e toque em **Abrir no Expo Go**.
3. Permita o acesso à rede local quando o iOS solicitar.

Se aparecer *Project is incompatible with this version of Expo Go*, compare
as versões na tela. Após atualizar o projeto, pare o servidor antigo e rode
`npm ci` e `npx expo start --go --lan --clear` em `mobile/`. Toque em
**Go home** no iPhone e leia o QR novamente. Se as versões continuarem
diferentes, siga o [guia de atualização do SDK](https://docs.expo.dev/workflow/upgrading-expo-sdk-walkthrough/).

### 3. Fluxo no app (depois que abrir)

O app abre em **Mapa**. O acelerômetro e o giroscópio, quando disponível,
começam a funcionar em primeiro plano. A leitura continua ao trocar de aba.

| Aba | O que fazer |
|-----|-------------|
| **Mapa** | Use a mira para centralizar o GPS, escolha uma camada e toque numa região. **Traçar rota** abre a seleção de saída e destino. |
| **Apoio** | Busque delegacias, serviços de urgência e pontos da sessão. Use **Usar localização** para ordenar por distância. |
| **Dados** | Confira a base SSP-SP, os filtros e o questionário opcional. |
| **Sensores** | Acompanhe frequência, cobertura do giroscópio, movimento e calibração. Pause ou retome a análise e gerencie a memória local. |

**Calibração automática**

Use o aparelho normalmente. Cada situação, **Repouso** e **Em movimento**,
precisa de 15 intervalos válidos e distintos de 2 s. Os 30 s de cada
situação podem se acumular em várias sessões. O app começa a comparar
cada situação assim que houver referência suficiente para ela. A análise
é experimental e presume que o uso habitual seja seu. Uma mudança de
movimento não identifica a pessoa que segura o aparelho.

A cada segundo com sinal novo, o app examina até 4 s de dados contínuos.
A comparação exige duas janelas válidas da mesma situação. As janelas
sobrepostas ajudam na leitura ao vivo, mas cada intervalo conta uma só
vez para a calibração. O app compara antes de atualizar a referência e
descarta sinais sintéticos, intervalos inadequados e desvios já detectados.
O gráfico mostra a variação da aceleração a cada 200 ms.

O monitor mantém até 10 s e 1.000 amostras em memória. Pausa, bloqueio e
saída do primeiro plano descartam o sinal bruto e os contadores da sessão.
Lacunas acima de 100 ms e mudanças de relógio interrompem o segmento.
A gravação opcional compartilha uma inscrição por sensor com o monitor.

**Lembrar neste iPhone** guarda histogramas numéricos de movimento
no SecureStore, com acesso restrito ao aparelho desbloqueado. A atualização
ocorre a cada cinco intervalos aceitos e ao pausar ou sair do primeiro plano.
O resumo não inclui eixos, GPS ou identificadores. Não há conta,
upload do resumo ou treino no app. Se o armazenamento falhar, a tela avisa.
Desligar a opção substitui o resumo salvo por um indicador de desativação
e mantém a referência atual em memória até encerrar o processo.
**Apagar referência** também limpa a memória e reinicia a calibração.
Gravações experimentais manuais têm controles de exclusão próprios.

### Movimento com outros apps abertos no iPhone

Na versão própria do SAIFEN, abra **Sensores**, mantenha **Lembrar neste
iPhone** ligado, ative **Aprender em segundo plano** e permita **Movimento
e Preparo Físico** no iOS. A opção começa desligada em cada instalação sem
preferência salva. No Expo Go, a análise funciona apenas em primeiro plano.
Nenhuma gravação manual é necessária. O sensor mede o movimento físico do
aparelho, inclusive no bolso e com a tela bloqueada. Ele não determina se
você está tocando na tela ou qual app está aberto.

- O [Core Motion](https://developer.apple.com/documentation/coremotion/cmsensorrecorder)
  registra só o acelerômetro a 50 Hz em solicitações de até 12 h. O horário
  mostrado é o fim solicitado. O iOS não fornece confirmação de cobertura
  contínua. O SAIFEN pede renovação quando restam até 4 h e há oportunidade
  de execução. Se o prazo vencer antes disso, pode haver uma lacuna.
- O [agendador do Expo](https://docs.expo.dev/versions/v58.0.0/sdk/background-task/)
  pede ao iOS oportunidades de processamento com intervalo mínimo de 60 min.
  O sistema decide quando executar. O agendador deste SDK pode exigir rede.
  Os cálculos são locais e funcionam também na retomada sem rede. Se o
  cofre estiver bloqueado, a leitura fica para a próxima oportunidade.
- O sistema pode levar [até três minutos para disponibilizar amostras](https://developer.apple.com/documentation/coremotion/cmsensorrecorder/accelerometerdata%28from%3Ato%3A%29).
  Na retomada, o app processa a parte disponível e volta a conferir a cada
  minuto enquanto estiver aberto. Só os limites dos trechos atrasados ficam
  na RAM. Encerrar o processo antes de recuperá-los pode perder esses trechos.
  A análise histórica não dispara alertas instantâneos.
- O [módulo Swift](modules/saifen-motion/ios/MotionWindows.swift) processa
  blocos de até 15 min fora da interface. Cada janela contínua de 100
  amostras produz cinco medidas de aceleração. A calibração combina essas
  medidas com o padrão local, sem inventar valores de giroscópio.
  O SecureStore guarda com o resumo apenas dois indicadores adicionais,
  o limite já processado e o prazo da solicitação. Não há lista de sessões,
  cópia de amostras, exportação automática ou envio para um servidor.
- Pausar a análise, desligar a memória, apagar a referência ou desativar
  a opção impede o uso de novos dados e as renovações. Para retomar a
  coleta em segundo plano, ative a opção novamente. Uma solicitação já
  feita ao iOS pode continuar até vencer. A Apple mantém as amostras no
  sistema por até três dias. Apagar a referência não apaga esse buffer.

**GRAVAR E EXPORTAR**

- **SALVAR ÚLTIMOS 10 S** copia a janela recente do monitor ao vivo assim
  que houver sinal contínuo suficiente. A gravação usa o rótulo
  `normal_presumed`. Para exportar, use os dois botões da coleta salva.

- **COLETAR USO HABITUAL** grava sensores reais por 10 s (~50 Hz) com o
  rótulo `normal_presumed`.
- **SIMULAR 10s** — IMU sintético, sem mexer o aparelho.
- **MAIS ANTIGA / MAIS RECENTE** percorrem as gravações experimentais do aparelho.
- **EXPORTAR JSONL / EXPORTAR METADADOS** abrem o compartilhamento do sistema.
  Exporte o par da mesma sessão para o [treino pela CLI](../pipeline/behavior/README.md).
- **EXCLUIR COLETA** remove o sinal e o manifesto após confirmação.
  Ao abrir o histórico, o app limpa novas sessões vencidas e arquivos
  órfãos de gravações interrompidas após 30 dias. Pares legados completos
  permanecem disponíveis para exclusão manual.

O manifesto v2 mede cadência, atrasos, lacunas, cobertura do giroscópio e
amplitude de movimento. O console do app registra um resumo por captura.
A exportação manual mantém os originais locais até exclusão ou expiração.
A coleta usa um pseudônimo local, separado da chave de envio de relatos.
Sair da tela ou suspender o app descarta a gravação em andamento.
Coletas vazias não geram arquivos.

A grade de análise é de 50 Hz. O iOS solicita amostras em intervalos de
20 ms. No Android, o app solicita 15 ms para acomodar o filtro nativo
e inclui `HIGH_SAMPLING_RATE_SENSORS` na build própria. Confira a
cadência efetiva no aparelho pelo manifesto de qualidade.

**ANALISAR 10 SEGUNDOS**

Em **Sensores → Analisar 10 segundos**, toque em **Continuar** e em
**Iniciar 10 s**. A captura fica na memória e usa a referência pessoal.
**Simular com dados de exemplo** e o teste sintético em **Diagnóstico**
usam o modelo global do bundle. Os exemplos não entram na calibração.

**Mapa — pânico e zona crítica**

- **PÂNICO** abre um relato interno ao SAIFEN. O relato não aciona a
  polícia nem registra um boletim oficial. Ao confirmar, o app busca uma
  posição de até 15 segundos com precisão de até 250 m. Se o GPS falhar,
  a tela oferece nova tentativa.
- O app salva o relato antes do envio, com hora, identificador do evento
  e uma chave local da instalação para o limite de envio. A tentativa
  atual tem prioridade sobre os relatos anteriores. Falhas de rede e
  limites de envio mantêm o relato pendente. Com Supabase configurado,
  o app tenta de novo ao abrir e ao voltar para primeiro plano. Enquanto
  ativo, repete a cada 5 a 120 s ou aguarda o prazo da RPC.
- O HUD mostra o nível da zona ou **indisponível** e informa se falta
  permissão de notificações. A leitura do HUD expira em 60 segundos sem
  posição nova. Na entrada em zona crítica, o app agenda
  uma notificação local. Dentro da mesma zona crítica, outro alerta exige
  15 minutos e mais de 400 m desde o último alerta agendado.
- No **Expo Go**, a localização funciona em primeiro plano. Para GPS em
  segundo plano é necessário um build EAS com a permissão correspondente.
  O monitor de zona é independente da coleta opcional do acelerômetro.

## Onde os dados ficam

| Dado | Onde |
|------|------|
| Coletas IMU explícitas | `Documents/…/behavior/<participante>/<sessão>.jsonl` e `.meta.json` no aparelho |
| Captura para análise | Memória durante a avaliação. A tela recebe apenas o resultado. |
| Heatmap KDE | `shared/heatmaps/` no repo; opcionalmente RPC Supabase |
| Relato de pânico | Fila local até a confirmação da RPC `report_crime` na tabela `crimes` (`source_file = mobile-panic`) |
| Calibração automática | Contagens locais no SecureStore ou somente em memória, conforme a preferência |
| Modelo de simulação | `mobile/assets/behavior/motion_model.json`, treinado na CLI |

Aplique as [migrations do Supabase](../supabase/migrations/) em ordem.
A partir de `20261222000001_private_reports.sql`, a RPC aceita a hora
original e o identificador estável do evento para deduplicar reenvios.

## Qualidade

```bash
cd mobile
nvm use 22
npm run typecheck
npm test                 # heatmap, telemetria, análise IMU, zona e fila de pânico
npm run test:parity      # features/score vs fixture Python
npm run lint
npx expo export --platform ios --platform android --output-dir /tmp/saifen-expo-export
npx --yes expo-doctor@1.21.9
```

`npm run test:zone` roda só `zone.test.ts`. Playbook: [docs/agents/quality.md](../docs/agents/quality.md).

## Estrutura

```
mobile/
├── package.json
├── app.json
├── eas.json                   # perfis EAS (development / preview / production)
├── eslint.config.js
├── test/                      # mocks CJS para `npm test`
├── App.tsx                    # SafeAreaProvider + zone monitor + RootNavigator
├── assets/                    # ícones, splash, behavior/motion_model.json
└── src/
    ├── theme/colors.ts
    ├── navigation/            # Mapa, Apoio, Dados e Sensores (stack IMU)
    ├── services/              # location, heatmap, crimes, zone, supabase, sensors
    ├── tasks/locationTask.ts  # background GPS (EAS)
    ├── hooks/useSensorStream.ts
    ├── screens/               # Map, Sensors hub, SensorTest, Collecting, Result, ...
    └── components/            # Controls, LiveMotion, PanicButton
```

## Fontes do mapa e de zona

**Mapa** usa o mesmo React do navegador em uma WebView local. Ao iniciar
ou exportar, o Metro executa [o empacotador do mapa](../tools/build-mobile-map.mjs).
Ele inclui as fatias do KDE, o resumo, a identificação da publicação e os
[cadastros e dados de circulação](../shared/mobility/README.md).
Reinicie o Metro após atualizar a web ou os dados. O mapa usa a fonte
JetBrains Mono embutida. As imagens das ruas e o cálculo das rotas requerem internet.

Escolha um distrito no canto superior ou toque no ícone de enquadramento para ver o município.
Alterne entre **Risco** (BOs em âmbar e vermelho), **Luz** (postes cadastrados
em violeta) e **Pedestres** (movimentação em verde). O toque em uma área abre
a leitura da camada ativa. **Zonas** mostra estimativas de partidas e
chegadas a pé da OD 2023/24 por km² em dia útil. O menu de período filtra
por faixas de seis horas. **Pontes** e **Estações** mostram contagens
de 2026. Use a lista para ir direto ao lugar pesquisado.

Em **Paradas de ônibus**, o ícone azul marca uma parada cadastrada no GeoSampa.
O número no canto indica quantas paradas estão agrupadas. Toque no grupo para
aproximar o mapa ou escolher uma parada pelo nome e código. Na ficha, use
**Traçar rota até aqui** para chegar a pé. O cadastro não inclui horários de chegada.

O botão de mira centraliza a posição e mostra a precisão disponível. A posição expira
em até um minuto sem atualização. Em **Apoio**, a localização depende de um
toque separado. O compartilhamento de respostas do questionário só ocorre ao
pedir a exportação.

No **Mapa**, toque no escudo com uma cruz para ativar **Pontos de apoio**.
Use os filtros de delegacias (escudo âmbar), urgências (cruz verde) e, quando
houver pontos adicionados na sessão, **Meus** (pino lilás). Um número indica
um grupo de locais. Toque nele para escolher um da lista ou toque em um ícone
individual para ver o nome, o endereço disponível e a origem. Com a posição
ativa, a ficha também mostra a distância em linha reta. O **X** volta à região
que você estava vendo. **Traçar rota até aqui** preenche o destino B.

Em **Traçar rota**, marque a saída e o destino. É possível consultar **Apoio**
ou **Dados** e voltar ao mapa com os pontos ainda selecionados. Uma posição recente habilita
**Usar GPS como saída**. Confira ou ajuste a hora de saída em São Paulo.
**Calcular a pé** envia os dois pontos ao [servidor público da FOSSGIS](https://routing.openstreetmap.de/about.html),
que registra a consulta. Se faltar alternativa, pode haver uma segunda
consulta com um ponto público de desvio. Em seguida o app compara no aparelho
a distância, a incidência geral de BOs, a luz cadastrada e as contagens da
Ciclocidade em 14 travessias com eixo confirmado nos turnos medidos. Dados
por zona e entradas nas estações não influenciam o custo da rota. Toque em uma opção para ver o trajeto em
ciano. A linha tracejada representa a alternativa. **Trajeto e critérios**
abre as vias percorridas e as limitações. Não há histórico de rotas no SAIFEN.
Leia os [critérios e limites da estimativa](../shared/mobility/README.md#como-são-comparados-os-percursos-a-pé).

O monitor de zona consulta a RPC `zone_risk` quando há Supabase configurado.
Se ela falhar, o monitor prefere o KDE municipal incluído no aplicativo
ao cache de publicações antigas. Usa o maior peso em 250 m e os mesmos quantis
da camada geral, independentemente dos filtros visuais. A RPC mantém os
critérios SQL próprios. Sem amostras suficientes, a zona fica indisponível.
Se a WebView falhar, o mapa nativo oferece **Reabrir mapa de risco**.

O CI compara o modelo de simulação com a cópia em `shared/` e testa a
calibração separadamente. [Treino e exportação](../pipeline/behavior/README.md)

## Configuração (.env)

Crie `mobile/.env` (não commitar):

```bash
EXPO_PUBLIC_SUPABASE_URL=https://xxxxx.supabase.co
EXPO_PUBLIC_SUPABASE_ANON_KEY=eyJhbGciOi...

# Em dev — URL de onde o app baixa os JSONs estáticos
EXPO_PUBLIC_SHARED_BASE=http://192.168.1.42:8000/shared
```

> Prefixe com `EXPO_PUBLIC_` para que sejam expostas ao bundle.

## Instalação local no iPhone

Com Xcode completo, uma equipe de assinatura configurada e o iPhone
conectado ao Mac, use o comando abaixo depois do setup. Selecione o
dispositivo físico. A versão Release inclui o JS e dispensa o Metro.

```bash
cd mobile
npm run ios:device
```

O [fluxo de desenvolvimento do Expo](https://docs.expo.dev/develop/development-builds/introduction/)
permite assinatura local com uma equipe pessoal. Para instalar por distribuição
interna do EAS, configure a equipe Apple Developer e registre o iPhone antes
de criar o build de prévia.

## Build EAS (preview)

Localização em segundo plano e o serviço de localização em foreground
do Android exigem um binário próprio. O perfil `preview` gera um binário
interno. Para o mapa nas builds Android, configure `SAIFEN_ANDROID_MAPS_API_KEY`
no ambiente de build com a chave do Maps SDK for Android, restrita ao
package e ao certificado de assinatura da build.

```bash
cd mobile
nvm use 22
npm i -g eas-cli            # ou: npx eas-cli
eas login
# projeto já linkado: @correadeoliveira/saifen
eas build --profile preview --platform ios
# Android (APK):
eas build --profile preview --platform android
```

Apple Developer / Google Play credentials entram no fluxo do EAS na
primeira vez. Builds internos (`distribution: internal`) não vão para as
lojas.

Instale o artefato pelo link da distribuição interna. Movimento e localização
têm permissões independentes. A análise do acelerômetro dispensa GPS.

## Próximos passos

- [x] Enviar relato interno via `POST /rest/v1/rpc/report_crime` no botão de pânico.
- [x] Background location + notificação local ao entrar em zona crítica (EAS).
- [x] Perfil EAS preview (`eas.json`). Rodar `eas init` + `eas build --profile preview`.
- [x] Análise de movimento sem cadastro, calibração local e coleta IMU opcional em JSONL.
