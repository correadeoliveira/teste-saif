# `mobile/` — App Expo (React Native)

> Cliente mobile do SAIFEN. Reaproveita todos os artefatos KDE de
> `shared/heatmaps/` e usa Supabase para registrar relatos internos
> a partir do GPS do dispositivo.
>
> **Status:** Expo SDK 57 (managed). Typecheck passa. Pânico e alerta de
> zona crítica já estão no app. Background location exige build EAS
> (`eas.json` perfil `preview`) — no Expo Go o GPS fica só em foreground.

## Node

SDK 57 exige **Node ≥ 22.13**. Há `.nvmrc` na raiz e em `mobile/` (`22`).

```bash
nvm use        # ou: nvm use 22
node -v        # esperado: v22.13+ (ex.: v22.23.x)
```

## Setup

```bash
cd mobile/
nvm use 22
npm ci                                 # lockfile: package-lock.json
npx expo install                       # garante versões SDK-compatíveis
```

## Rodar em desenvolvimento (iPhone físico)

O projeto é **Expo Go**. Não existe app nativo instalado no iPhone neste
MVP. A URL `exp://…` **não é um site**: Safari / Chrome não abrem o SAIFEN.

### 1. Mac

```bash
cd mobile
nvm use 22
npx expo start
```

O terminal mostra um QR code e uma URL no formato:

```
exp://192.168.x.x:8081
```

iPhone e Mac precisam estar no **mesmo Wi-Fi**.

Se a LAN falhar (mesmo Wi-Fi, mas o celular não alcança o Mac):

```bash
npx expo start --tunnel
```

### 2. iPhone — abrir no Expo Go (não no navegador)

1. Instale **Expo Go** na App Store (SDK do app e do projeto precisam
   bater; hoje: **SDK 57**).
2. **Não cole** `exp://…` no Safari.
3. Abra o projeto de um destes jeitos:
   - **Câmera do iOS:** aponte para o QR do terminal → toque na
     notificação / banner **Abrir no Expo Go**.
   - **Dentro do Expo Go:** ícone de scan (QR) → aponte para o QR.
   - **Expo Go → Enter URL manually:** cole `exp://192.168.x.x:8081`
     (ainda no Expo Go, não no navegador).

Se o iPhone disser *Project is incompatible with this version of Expo Go*,
o SDK do projeto e o do Expo Go estão diferentes. Este repo está em SDK 57.

### 3. Fluxo no app (depois que abrir)

O app abre na aba **MAPA**. A análise e a coleta IMU ficam em **SENSORES**.

| Aba / tela | Para quê |
|------------|----------|
| **MAPA** | Home: heatmap KDE, HUD de zona, botão **PÂNICO**. |
| **SENSORES** | Hub da análise, coleta e diagnóstico IMU. |
| **ANALISAR MOVIMENTO** | Compara 10 s de acelerômetro com a referência global. |
| **TEST SENSORS** | Coleta explícita de uso habitual com exportação JSONL e manifesto. |
| **DEBUG** | IMU ao vivo + replay sintético no modelo. |

**TEST SENSORS**

- **COLETAR USO HABITUAL** grava sensores reais por 10 s (~50 Hz) com o
  rótulo `normal_presumed`.
- **SIMULAR 10s** — IMU sintético, sem mexer o aparelho.
- Sucesso típico: `saved ~500 samples @ ~50 Hz` e um path
  `…/Documents/…/behavior/<participante>/<session>.jsonl`.
- **MAIS ANTIGA / MAIS RECENTE** percorrem as gravações experimentais do aparelho.
- **EXPORT JSONL / EXPORT META** abrem o compartilhamento do sistema.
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

**ANALISAR MOVIMENTO**

Abra **SENSORES → ANALISAR MOVIMENTO → CONTINUAR → START 10s**. No simulador,
use **SIMULAR 10s**. O resultado apresenta movimento esperado, movimento
atípico ou sinal insuficiente, com a referência mais próxima quando há
janelas válidas. A análise roda offline com a captura em memória. O app
registra no console o resultado, a duração, a versão e a origem do modelo,
a qualidade agregada e, quando disponíveis, o contexto, a pontuação e o
motivo de descarte. A telemetria omite identificadores, coordenadas e amostras.
A referência sintética 2.0 usa aceleração vetorial, variação de aceleração,
periodicidade e giroscópio opcional. Ela não identifica uma pessoa.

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
- No **Expo Go** o GPS é só em foreground (`alertas foreground` no HUD).
  Background location precisa do build EAS (`alertas background`).

## Onde os dados ficam

| Dado | Onde |
|------|------|
| Coletas IMU explícitas | `Documents/…/behavior/<participante>/<sessão>.jsonl` e `.meta.json` no aparelho |
| Captura para análise | Memória durante a avaliação. A tela recebe apenas o resultado. |
| Heatmap KDE | `shared/heatmaps/` no repo; opcionalmente RPC Supabase |
| Relato de pânico | Fila local até a confirmação da RPC `report_crime` na tabela `crimes` (`source_file = mobile-panic`) |
| Referência de movimento | `mobile/assets/behavior/motion_model.json`, treinada no CLI |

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
```

`npm run test:zone` roda só `zone.test.ts`. Playbook: [docs/agents/quality.md](../docs/agents/quality.md).

## Expo doctor

`npx expo-doctor` deve passar no SDK 57. `npm run test:parity` compara
features/score com o fixture Python.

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
    ├── navigation/            # tabs: Mapa (home) + Sensores (stack IMU)
    ├── services/              # location, heatmap, crimes, zone, supabase, sensors
    ├── tasks/locationTask.ts  # background GPS (EAS)
    ├── hooks/useSensorStream.ts
    ├── screens/               # Map, Sensors hub, SensorTest, Collecting, Result, ...
    └── components/            # Crt, PanicButton
```

## Fontes do mapa e de zona

O mapa tenta `get_heatmap_grid` no Supabase, o JSON em
`EXPO_PUBLIC_SHARED_BASE`, o cache da fatia com origem validada e a
demonstração local. A tela informa a fonte usada. Quando a RPC
`zone_risk` está indisponível, os alertas usam o cache completo da fatia
geral validada. A ausência de amostras em até 250 m deixa a zona
indisponível. O cache v3 substitui o recorte parcial das versões antigas.
O Google Maps no Android exibe a camada nativa de calor. No iOS, o Apple
Maps exibe o mapa-base e o HUD de zona.

A referência IMU distribuída inicialmente é demonstrativa. O CI compara
o resultado stateless do app e o do Python e confere o modelo em `shared/`
com a cópia do bundle. [Treino e exportação](../pipeline/behavior/README.md)

## Configuração (.env)

Crie `mobile/.env` (não commitar):

```bash
EXPO_PUBLIC_SUPABASE_URL=https://xxxxx.supabase.co
EXPO_PUBLIC_SUPABASE_ANON_KEY=eyJhbGciOi...

# Em dev — URL de onde o app baixa os JSONs estáticos
EXPO_PUBLIC_SHARED_BASE=http://192.168.1.42:8000/shared
```

> Prefixe com `EXPO_PUBLIC_` para que sejam expostas ao bundle.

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

No dispositivo, instale o artefato (TestFlight interno / link Expo) e
conceda **Localização sempre** + notificações.

## Próximos passos

- [x] Enviar relato interno via `POST /rest/v1/rpc/report_crime` no botão de pânico.
- [x] Background location + notificação local ao entrar em zona crítica (EAS).
- [x] Perfil EAS preview (`eas.json`). Rodar `eas init` + `eas build --profile preview`.
- [x] Coleta IMU em JSONL e análise de movimento stateless no aparelho.
