---
version: alpha
name: SAIFEN
description: Interface de terminal CRT para explorar o mapa e ler sinais de risco urbano.
colors:
  react-phosphor: "#ffcb00"
  react-secondary: "#d9a600"
  react-dim: "#8a6d00"
  react-line: "#3d3000"
  react-background: "#0a0800"
  react-panel: "#0f0c00"
  react-warning: "#ff7a1a"
  react-danger: "#ff2200"
  web-background: "#020805"
  web-panel: "rgba(4, 14, 8, 0.92)"
  web-text: "#c8d8c0"
  green-phosphor: "#00FF9F"
  green-bright: "#39FF14"
  mobile-background: "#000000"
  mobile-text: "#E6FFE6"
  mobile-warning: "#FFD93D"
  mobile-risk-high: "#FF8C42"
  mobile-danger: "#FF5454"
typography:
  react-control:
    fontFamily: "JetBrains Mono, monospace"
    fontSize: "9px"
    letterSpacing: "0.1em"
  react-readout:
    fontFamily: "JetBrains Mono, monospace"
    fontSize: "10px"
  react-filter:
    fontFamily: "JetBrains Mono, monospace"
    fontSize: "11px"
  web-body:
    fontFamily: "Share Tech Mono, Courier New, monospace"
    fontSize: "13px"
    lineHeight: 1.5
  web-display:
    fontFamily: "VT323, Share Tech Mono, monospace"
  mobile-body:
    fontFamily: "monospace"
    fontSize: "13px"
    lineHeight: "20px"
  mobile-title:
    fontFamily: "monospace"
    fontSize: "16px"
    letterSpacing: "2px"
rounded:
  react-tab: "2px"
  map-popup: "4px"
  web-drawer-top: "12px"
spacing:
  react-legend-inset: "8px"
  mobile-hud-padding: "12px"
  mobile-screen-padding: "16px"
components:
  react-active-tab:
    textColor: "{colors.react-phosphor}"
    rounded: "{rounded.react-tab}"
  mobile-crt-button:
    textColor: "{colors.green-phosphor}"
    padding: "12px 14px"
  mobile-crt-button-danger:
    textColor: "{colors.mobile-danger}"
    padding: "12px 14px"
---

# Design System — SAIFEN

## Overview

O padrão existente é o terminal CRT. O mapa ocupa o espaço principal. Navegação, filtros e leituras ficam nas bordas, com ícones pequenos, texto monoespaçado, contornos finos e brilho concentrado nos estados ativos. O React usa fósforo âmbar. O HTML/JS usa fósforo verde. O app Expo combina o mapa âmbar com o painel de movimento verde.

Esta referência parte da interface em `44d58eb`, revisão anterior ao trabalho desta sessão. Os arquivos de implementação indicados abaixo são a referência para os valores e estados de cada cliente.

## Colors

- **React.** O âmbar luminoso marca seleção e leitura principal. Os tons âmbar mais escuros sustentam legendas, divisórias e controles inativos sobre os fundos quase pretos. Laranja e vermelho assinalam risco. Azul identifica certas camadas, como a de transporte. [Paleta e componentes](src/app/App.tsx) · [Tema CSS](src/styles/theme.css)
- **HTML/JS.** O verde fosforescente identifica comandos, estados ativos e o HUD. Fundos verde-pretos, linhas verdes translúcidas e texto cinza-esverdeado dão contraste. Vermelho e âmbar recebem alertas e avisos. [Variáveis CRT](web/style.css)
- **Expo.** Preto, verde fosforescente e texto verde-claro compõem o HUD e as telas de sensores. A escala de zona usa verde vivo, amarelo, laranja e vermelho para baixo, médio, alto e crítico. O botão **PÂNICO** usa vermelho. [Paleta nativa](mobile/src/theme/colors.ts) · [Botão de pânico](mobile/src/components/PanicButton.tsx)
- **Heatmap React.** A rampa passa de âmbar para laranja e vermelho. Os limites entre faixas vêm dos quantis p70, p90 e p97 da fatia carregada. A legenda e a textura usam a mesma escala. [Escala de risco](src/map/riskScale.js)

## Typography

- **React.** JetBrains Mono sustenta a interface e o questionário. Os controles do mapa usam rótulos curtos, em caixa alta, com espaçamento aberto entre letras. A legenda compacta usa 8–9 px para cortes, amostra e faixa. Inter também está disponível no CSS de fontes. [Fontes](src/styles/fonts.css) · [Legenda e controles](src/app/App.tsx) · [Questionário](src/app/components/Questionnaire.tsx)
- **HTML/JS.** Share Tech Mono é a base dos painéis e status. VT323 aparece no logotipo do boot e em chamadas de leitura. [Tipografia CRT](web/style.css)
- **Expo.** A tipografia monoespaçada da plataforma identifica títulos, valores e controles. Use 16 pt nos títulos de seção, 13 pt nas leituras e 11 pt nas abas. A descrição da calibração usa 15 pt e o estado principal usa 20 pt. Nas listas do mapa embarcado use 14 px para o nome e 12 px para detalhes. [Componentes CRT](mobile/src/components/Crt.tsx) · [Abas](mobile/src/navigation/NavigationBar.tsx) · [Telas do mapa](src/styles/mobile-map.css)

## Layout

- **React.** A interface ocupa a altura disponível num quadro central de até 430 px. A barra `VIGIL_OS` traz a região do mapa, o relógio de São Paulo e o acesso aos filtros. O mapa ocupa o restante do quadro. A legenda fica no canto superior esquerdo com **HEAT** ativo. A barra `HEAT / SAFE / LUZ / BUS / FLUXO / ROTAS` fica a 16% da base do mapa e sobe em telas baixas para manter 8 px de folga acima da navegação `MAPA / PONTOS / STATS`, posicionada a `8dvh` da base. A navegação fica transparente sobre o mapa e opaca sobre listas, que medem a área ocupada pela barra para preservar o último conteúdo. [Composição React](src/app/App.tsx)
- **HTML/JS.** A composição de tela cheia usa HUD superior, barra inferior e painel lateral de 340 px. A 900 px, o painel passa a 300 px. A 768 px, vira gaveta inferior de largura integral, acionada pelo controle móvel e limitada a 60 vh. A 480 px, o boot e a marca ficam mais compactos. [Layout e breakpoints](web/style.css)
- **Expo no iPhone.** Mantenha uma única barra nativa com **Mapa**, **Pontos**, **Stats** e **Sensores**. Reserve 56 pt mais a área segura inferior. A faixa superior respeita o recorte da câmera e reúne o estado do movimento e **PÂNICO**. O mapa abre em âmbar com **HEAT** ligado, legenda recolhida à esquerda e **GPS** à direita. A posição em verde fica sobre a camada de risco. As seis camadas ficam ao alcance do polegar, acima das abas. O mapa nativo só aparece em caso de falha da WebView, com ação de recuperação. [Mapa](mobile/src/screens/ExploreScreen.tsx) · [Abas](mobile/src/navigation/NavigationBar.tsx)
- **Segundo plano no iPhone.** Em **Sensores**, posicione a opção de coleta abaixo da memória local. Mostre o prazo solicitado ao iOS e se há leituras pendentes. Distinga o estado da análise ao vivo da recuperação de dados históricos. No Expo Go, explique a limitação em uma linha de ajuda e omita o controle indisponível.
- **Leituras e controles no iPhone.** Em **Sensores**, priorize estado, pausa, gráfico ao vivo e progresso separado de repouso e movimento. Agrupe a retenção e a exclusão da referência junto ao progresso. Deixe gravação e diagnóstico abaixo como ferramentas opcionais. Mantenha a rolagem com texto ampliado, rótulos legíveis e alvos de toque de pelo menos 44 pt. Identifique simulações de sensores em texto e use somente dados observados ou cadastrados no mapa. [Movimento](mobile/src/components/LiveMotion.tsx) · [Sensores](mobile/src/screens/HomeScreen.tsx)

## Elevation & Depth

- **React.** As scanlines têm baixa opacidade e deixam passar os gestos no mapa. Os colchetes enquadram o mapa e o brilho do CRT realça seleção. A barra de camadas e a legenda têm fundos escuros translúcidos com desfoque localizado. Os popups retomam a moldura e a tipografia CRT. O filtro escuro atua nos tiles do mapa-base. O Canvas une o calor em zonas geográficas de diâmetro nominal de 340 m. Preserve bordas âmbar, núcleos laranja e vermelhos, escala de quantis da fatia e ruas legíveis. O limite de opacidade é 60% com calor isolado e 36% sobre pontos ou rotas. O panorama municipal usa a grade geral contínua até o zoom 12. A intensidade não é recalculada ao mover a câmera. Mantenha os pesos baixos visíveis no panorama e reduza a opacidade do calor quando houver outras camadas. [Camadas do mapa](src/styles/index.css) · [HUD e painéis](src/app/App.tsx) · [Renderização do calor](src/map/CrimeMap.js)
- **HTML/JS.** Scanlines, vinheta, grade discreta e brilho de fósforo se sobrepõem ao mapa. O boot usa linhas sequenciais. Pulso e piscada assinalam conexão, alertas e cursor. [Efeitos e keyframes](web/style.css)
- **Expo.** A profundidade vem do HUD preto translúcido sobre o mapa e do contorno verde fino. A reação ao toque no botão CRT é um preenchimento verde leve. [HUD e interação](mobile/src/components/Crt.tsx) · [Mapa](mobile/src/screens/MapScreen.tsx)

## Shapes

- Chips, barras e painéis CRT usam geometria retangular e bordas finas. As abas React têm raio de 2 px e o mapa é enquadrado por colchetes em L. [Componentes React](src/app/App.tsx)
- O HTML/JS usa raio de 12 px nos cantos superiores da gaveta móvel. Marcadores e indicadores usam formas próprias para distingui-los dos controles. [Estilos HTML/JS](web/style.css)

## Components

- **Barra de camadas React.** Ícone sobre rótulo. Ativação combina âmbar mais forte, preenchimento sutil, brilho e traço inferior. Cada camada mantém sua posição no grupo e tem área de toque de pelo menos 44 × 44 px a partir de 320 px de largura. [QuickBar](src/app/App.tsx)
- **Filtros React.** A gaveta acessível a partir do mapa reutiliza os controles da aba STATS. Chips de contorno têm altura mínima de 32 px e usam losango vazado no estado inativo e cheio no ativo. O botão de salvar confirma a persistência local. [Filtros e chips](src/app/App.tsx)
- **Legenda React.** Cabeçalho recolhível, identificação da fatia, rampa proporcional, quatro faixas com limites numéricos, contagem e mediana. [RiskLegend](src/app/App.tsx)
- **Inspeção do mapa React.** Com **HEAT** ativo, o toque abre um popup que identifica a fatia carregada. Quando há uma amostra a até 500 m, a leitura inclui seu peso relativo e sua distância até o ponto tocado. [Inspeção](src/map/CrimeMap.js)
- **Questionário React.** Uma tela rolável agrupa o conteúdo em seções expansíveis. Opções selecionadas usam borda e fundo âmbar. O rodapé reúne as ações de pular, concluir e baixar uma cópia opcional. [Questionário](src/app/components/Questionnaire.tsx)
- **HUD e gaveta HTML/JS.** O HUD reúne marca e estado do sistema. A gaveta organiza camadas e filtros. Contadores, contexto e alertas têm áreas próprias. [Estrutura](web/index.html) · [Estilo CRT](web/style.css)
- **Botão e HUD Expo.** `CrtButton` define os estados normal, pressionado, desabilitado e de ação crítica. `Hud` reúne título e linhas de status dentro de uma moldura fina. O botão **PÂNICO** mantém sua posição e cor próprias. [CrtButton e Hud](mobile/src/components/Crt.tsx) · [Pânico](mobile/src/components/PanicButton.tsx)

## Dados, origem e estados

- Preserve a legenda no mapa e o painel de contexto no HTML/JS. Indique a fatia efetiva, a composição pelo maior peso ou a ampliação de um filtro indisponível. A ausência de amostra tem texto próprio.
- No mapa React e no iPhone, identifique a origem e a data de cada camada. Reserve o ciano para o caminho a pé. Use as [escalas compartilhadas](src/map/heatZones.js) para o Canvas e a legenda. **HEAT** vai de âmbar a vermelho, **LUZ** de violeta a branco frio e **FLUXO** de verde escuro a verde luminoso. Exiba uma superfície por vez, sem empilhar escalas. Mantenha o nome da camada, sua unidade e o período junto à cor. O campo de viagens a pé respeita as zonas OD. A suavização não ultrapassa áreas sem dados. Não mostre pinos simulados para representar contagens ou postes. Na falta de observações, informe a lacuna. Mantenha os pontos da sessão distintos do cadastro público.
- A rota selecionada é ciano contínuo. Uma alternativa usa tracejado âmbar. Mostre tempo, distância e cobertura na comparação. Use **Sugerida** apenas quando houver suporte para comparar. A indicação é uma estimativa. Exponha dados ausentes e mantenha o horário e os critérios acessíveis.
- O seletor de distrito fica no cabeçalho. **SP** enquadra toda a cidade. A seleção de origem e destino tem prioridade sobre popups. A barra inferior mantém os seis botões na mesma posição e exibe as ações da camada logo acima.
- Na lista de pontos, indique de onde vem a distância e permita solicitar a localização. Mensagens de validação aparecem junto ao campo ou ação correspondente.
- No Expo, use o HUD existente para a origem do mapa e a permissão de alertas. O relato interno distingue pendência de envio e confirmação do servidor.

## Do's and Don'ts

- Preserve a paleta e a tipografia do cliente em que a mudança será feita. Reuse seus controles, painéis e navegação.
- Mantenha ruas, marcadores e legenda legíveis com o calor ligado. Use a escala da fatia para relacionar cor e intensidade.
- Use os espaços de status existentes para mudanças de dados. Reserve uma nova sobreposição para uma mudança visual aprovada.
- Verifique mudanças de interface no mapa com e sem calor, nos painéis de lista e no questionário. No React, inclua uma tela estreita e a coluna de 430 px em desktop. No HTML/JS, confira os dois lados do breakpoint de 768 px. No Expo, confira as áreas seguras e o tamanho de texto aumentado. Teste GPS, filtros e alternância entre abas com o questionário aberto. Confira a largura de 390 pt do iPhone 12 e uma tela estreita de 320 pt.
