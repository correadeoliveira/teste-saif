# `web/` — Frontend Web (Leaflet → Mapbox GL JS)

> Cliente web cyberpunk que consome os artefatos KDE gerados em
> `shared/heatmaps/*` pelo pipeline Python e (futuramente) o Supabase
> para dados em tempo real.

## Como rodar localmente

Os dois clientes usam o contrato de `/shared/heatmaps/` e o loader em
`shared/web/heatmap-loader.js`. Use Node 22 na raiz do monorepo.

```bash
npm ci
npm run dev          # React/Vite em http://localhost:5173/
./tools/dev-web.sh   # HTML/JS em http://127.0.0.1:8000/web/
npm run build       # React + artefatos públicos em dist/
npm run preview     # React de produção em http://localhost:4174/
```

O HTTP server de `dev-web.sh` serve os arquivos públicos do cliente HTML/JS
e do heatmap. Para um aparelho na rede de desenvolvimento, rode
`SAIFEN_WEB_HOST=0.0.0.0 ./tools/dev-web.sh` e use o IP local no
`EXPO_PUBLIC_SHARED_BASE` do mobile.

No React, **FILTROS** abre a gaveta a partir do mapa. Ela compartilha as
seleções da aba **STATS** e salva as preferências no navegador. **FLUXO**
exibe estimativas da Pesquisa OD por zona e período, travessias monitoradas
pela Ciclocidade e entradas em estações do Metrô e da CPTM. As três fontes
têm unidades diferentes e não são somadas. **HEAT**, **LUZ** e **FLUXO**
alternam a superfície colorida do mapa. **ROTAS** consulta o
OSRM somente após a confirmação dos dois pontos. Quando houver alternativas,
o app compara a exposição no aparelho. Pode consultar um desvio por uma
parada pública. Não há garantia de segurança. A barra superior permite
selecionar um dos 96 distritos e mostra o horário de São Paulo.
Consulte [fontes, coberturas e privacidade](../shared/mobility/README.md). O questionário é opcional e
mantém as respostas em memória. **BAIXAR JSON** exporta apenas perguntas
visíveis e respondidas. **Pular** e **Concluir** descartam a sessão sem
enviar respostas. O Vite deixou de aceitar perfis. O app limpa o antigo
rascunho do navegador ao abrir, preservando as preferências salvas de filtros.

**PONTOS** exibe os equipamentos públicos de apoio e a origem das distâncias.
**Usar localização** solicita uma posição para ordenar a lista. A posição
é descartada ao sair da aba. Pontos e áreas adicionados ficam na sessão.
**STATS** identifica o recorte temporal e mostra o total da base inteira.
A versão HTML/JS independente em `web/` continua com suas camadas de demonstração.

## Estrutura

```
web/
├── index.html                # entrypoint
├── style.css                 # tema CRT/cyberpunk
├── assets/                   # imagens, ícones, fontes locais
└── src/
    ├── main.js               # bootstrap (cria App)
    ├── config/
    │   └── env.js            # URL Supabase, feature flags (futuro)
    ├── core/
    │   └── App.js            # orquestrador
    ├── data/
    │   ├── HeatmapLoader.js  # fetch /shared/heatmaps/*.json (+ cache)
    │   ├── SupabaseClient.js # cliente Supabase (fallback no estático)
    │   └── MockData.js       # fallback completo (rodar sem pipeline)
    ├── map/
    │   ├── CrimeMap.js       # Leaflet wrapper
    │   ├── LayerManager.js   # toggle de camadas (heatmap, safepoints…)
    │   ├── MarkerManager.js  # POIs (farmácias, delegacias, hospitais)
    │   ├── RouteManager.js   # rotas seguras
    │   ├── FlowLayer.js      # densidade de pessoas
    │   └── LightingLayer.js  # iluminação noturna
    └── ui/
        ├── BootScreen.js     # CRT init sequence
        ├── AlertSystem.js    # toasts + feed
        ├── HUDController.js  # HUD principal
        ├── FilterSystem.js   # filtros de tipo/período
        └── RiskAnalyzer.js   # narrativa de risco
```

## Fontes e fallbacks

Os dois clientes validam a fatia pedida. Para combinar períodos ou tipos,
carregam as fatias correspondentes e usam o maior peso por posição.
Cada fatia tem normalização própria. Essa composição não é uma contagem
de BOs nem um novo ajuste KDE. Se uma fatia faltar, a seleção é ampliada
para o tipo completo ou para a base geral, com aviso. Sem base válida, o
React indica ausência de dados. Só o cliente HTML/JS legado ativa a demonstração. A análise do HTML/JS usa a amostra
mais próxima em 500 m e os quantis da fatia exibida. Sem amostra, o HUD
indica ausência de dados. O HTML/JS mostra a origem na
barra de contexto. A legenda do React mostra a fatia carregada quando a
camada de calor tem uma escala calculada. `shared/summary.json` descreve
o total da base SSP-SP. O console registra a origem, duração, contagem e
ocorrência de fallback do carregamento.
O React usa Canvas 2D para desenhar as faixas da legenda em ordem crescente
de peso. Os valores de amostras sobrepostas não são somados.
Com **HEAT** ativo, tocar no mapa mostra o peso da amostra mais próxima da
fatia em até 500 m ou indica que o recorte carregado não tem amostra ali.

## CI

O CI valida o HTML e os imports relativos, testa o loader e os fallbacks,
compila o Vite e abre os dois clientes em Chromium com as respostas de
rede simuladas. O smoke test abre as gavetas por toque, aplica filtros,
verifica as contagens e os controles de rota e confere o desenho em Canvas.
[Playbook de qualidade](../docs/agents/quality.md).

## Deploy (futuro)

- **React/Vite**: publicar `dist/`, que já inclui os artefatos públicos.
- **HTML/JS**: publicar `web/`, `shared/web/` e os artefatos públicos definidos em `tools/public-files.mjs`.

## Migração para Mapbox GL JS

O `CrimeMap.js` encapsula Leaflet. Para migrar:

1. Adicionar fonte `mapbox-gl` no `index.html`.
2. Trocar `L.heatLayer(points)` por `map.addSource('heat', {type:'geojson', data:'/shared/heatmaps/heatmap_grid.geojson'})`.
3. Usar `heatmap-weight: ['get', 'density']` no paint.

A interface pública de `CrimeMap` (init, applyFilters, loadRealHeatmap)
permanece a mesma para não quebrar `App.js`.
