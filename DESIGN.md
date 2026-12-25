---
version: alpha
name: SAIFEN
description: Interface de terminal CRT para explorar o mapa e ler sinais de risco urbano.
colors:
  react-phosphor: "#ffcb00"
  react-secondary: "#ffe69a"
  react-dim: "#c7a950"
  react-line: "#614e12"
  react-background: "#0a0800"
  react-panel: "#110e03"
  react-warning: "#ff7a1a"
  react-danger: "#ff806c"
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
    fontSize: "12px"
    letterSpacing: "0.1em"
  react-readout:
    fontFamily: "JetBrains Mono, monospace"
    fontSize: "13px"
  react-filter:
    fontFamily: "JetBrains Mono, monospace"
    fontSize: "13px"
  web-body:
    fontFamily: "Share Tech Mono, Courier New, monospace"
    fontSize: "13px"
    lineHeight: 1.5
  web-display:
    fontFamily: "VT323, Share Tech Mono, monospace"
  mobile-body:
    fontFamily: "monospace"
    fontSize: "15px"
    lineHeight: "22px"
  mobile-title:
    fontFamily: "monospace"
    fontSize: "17px"
    letterSpacing: "1.5px"
rounded:
  react-tab: "2px"
  map-popup: "2px"
  web-drawer-top: "12px"
spacing:
  react-legend-inset: "14px"
  mobile-hud-padding: "16px"
  mobile-screen-padding: "20px"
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

A disposição prioriza a caminhada com uma mão. A identidade vem do CRT da revisão `0f29180`. Preserve os controles retangulares, o traço fino, a caixa alta nos comandos e o brilho localizado a cada mudança de layout. Consulte [o contexto de produto](PRODUCT.md) para entender as decisões de uso.

## Colors

- **React.** O âmbar luminoso marca seleção e leitura principal. Os tons âmbar mais escuros sustentam legendas, divisórias e controles inativos sobre os fundos quase pretos. Laranja e vermelho assinalam risco. Azul identifica certas camadas, como a de transporte. [Paleta e navegação](src/styles/index.css) · [Camadas](src/styles/map.css)
- **HTML/JS.** O verde fosforescente identifica comandos, estados ativos e o HUD. Fundos verde-pretos, linhas verdes translúcidas e texto cinza-esverdeado dão contraste. Vermelho e âmbar recebem alertas e avisos. [Variáveis CRT](web/style.css)
- **Expo.** Preto, verde fosforescente e texto verde-claro compõem o HUD e as telas de sensores. A escala de zona usa verde vivo, amarelo, laranja e vermelho para baixo, médio, alto e crítico. O botão **PÂNICO** usa vermelho. [Paleta nativa](mobile/src/theme/colors.ts) · [Botão de pânico](mobile/src/components/PanicButton.tsx)
- **Heatmap React.** A rampa passa de âmbar para laranja e vermelho. Os limites entre faixas vêm dos quantis p70, p90 e p97 da fatia carregada. A legenda e a textura usam a mesma escala. [Escala de risco](src/map/riskScale.js)

## Typography

- **React.** A [JetBrains Mono local](src/assets/fonts/README.md) acompanha a WebView. Use 12–13 px nas abas e camadas, 14–16 px no conteúdo e 16 px nos campos editáveis. Use caixa mista nos endereços, descrições e instruções. Reservar o brilho de fósforo para realces evita borrões em blocos de leitura. [Fontes](src/styles/fonts.css) · [Listas e gráficos](src/styles/city-sections.css)
- **HTML/JS.** Share Tech Mono é a base dos painéis e status. VT323 aparece no logotipo do boot e em chamadas de leitura. [Tipografia CRT](web/style.css)
- **Expo.** Menlo no iOS e monospace no Android. Títulos de seção usam 17 pt, textos 15 pt e abas 11 pt. O cabeçalho acomoda sinal e marca em duas linhas quando o espaço é curto. [Tipografia](mobile/src/theme/typography.ts) · [Abas](mobile/src/navigation/NavigationBar.tsx)

## Layout

- **React.** O mapa abre com **Risco** ativo. Distrito e filtros ficam no topo. As três superfícies, a legenda e a ação **Traçar rota** ficam acima das abas. Em telas baixas, distribua os botões laterais pelos dois lados para liberar o GPS. A partir de 780 px de largura, ou em paisagem com largura mínima de 580 px e altura máxima de 425 px, os controles passam para um painel lateral. A navegação web sobe para o cabeçalho a partir de 840 px. [Composição](src/app/App.tsx) · [Controles e medidas](src/styles/map.css)
- **HTML/JS.** A composição de tela cheia usa HUD superior, barra inferior e painel lateral de 340 px. A 900 px, o painel passa a 300 px. A 768 px, vira gaveta inferior de largura integral, acionada pelo controle móvel e limitada a 60 vh. A 480 px, o boot e a marca ficam mais compactos. [Layout e breakpoints](web/style.css)
- **Expo no iPhone.** Mantenha uma única barra nativa com **Mapa**, **Apoio**, **Dados** e **Sensores**. Reserve pelo menos 56 pt mais a área segura inferior. O cabeçalho mostra marca, leitura de movimento e **PÂNICO**. A WebView aproveita a área entre as barras. O mapa nativo aparece em caso de falha, com uma ação para recuperar a WebView. [Mapa](mobile/src/screens/ExploreScreen.tsx) · [Abas](mobile/src/navigation/NavigationBar.tsx)
- **Segundo plano no iPhone.** Em **Sensores**, posicione a opção de coleta abaixo da memória local. Mostre o prazo solicitado ao iOS e se há leituras pendentes. Distinga o estado da análise ao vivo da recuperação de dados históricos. No Expo Go, explique a limitação em uma linha de ajuda e omita o controle indisponível.
- **Leituras e controles no iPhone.** Em **Sensores**, priorize estado, pausa, gráfico ao vivo e progresso separado de repouso e movimento. Agrupe a retenção e a exclusão da referência junto ao progresso. Deixe gravação e diagnóstico abaixo como ferramentas opcionais. Mantenha a rolagem com texto ampliado, rótulos legíveis e alvos de toque de pelo menos 44 pt. Identifique simulações de sensores em texto e use somente dados observados ou cadastrados no mapa. [Movimento](mobile/src/components/LiveMotion.tsx) · [Sensores](mobile/src/screens/HomeScreen.tsx)

## Elevation & Depth

- **React.** As scanlines têm baixa opacidade e deixam passar os gestos no mapa. Os colchetes enquadram o mapa e o brilho do CRT realça seleção. A barra de camadas e a legenda compartilham um fundo escuro opaco. Os controles sobre as ruas usam preto translúcido. Os popups retomam a moldura e a tipografia CRT. O filtro escuro atua nos tiles do mapa-base. O Canvas une o calor em zonas geográficas de diâmetro nominal de 340 m. Preserve bordas âmbar, núcleos laranja e vermelhos, escala de quantis da fatia e ruas legíveis. O limite de opacidade é 60% com calor isolado e 36% sobre pontos ou rotas. Na camada **Risco** sem filtros, mantenha a mancha contínua da grade KDE até o zoom 14, inclusive ao selecionar um distrito. No zoom 15, combine a grade e as zonas individuais em partes iguais, sem somar opacidades. A partir do zoom 16, exiba apenas as zonas individuais. Para filtros de tipo e período ou na ausência de grade compatível, use as amostras da fatia carregada. A intensidade não é recalculada ao mover a câmera. Mantenha os pesos baixos visíveis no panorama e reduza a opacidade do calor quando houver outras camadas. [Camadas do mapa](src/styles/map.css) · [HUD e painéis](src/app/components/MapWorkspace.tsx) · [Renderização do calor](src/map/HeatLayer.js)
- **HTML/JS.** Scanlines, vinheta, grade discreta e brilho de fósforo se sobrepõem ao mapa. O boot usa linhas sequenciais. Pulso e piscada assinalam conexão, alertas e cursor. [Efeitos e keyframes](web/style.css)
- **Expo.** A profundidade vem do HUD preto translúcido sobre o mapa e do contorno verde fino. A reação ao toque no botão CRT é um preenchimento verde leve. [HUD e interação](mobile/src/components/Controls.tsx) · [Mapa](mobile/src/screens/MapScreen.tsx)

## Shapes

- Chips, barras e painéis CRT usam geometria retangular e bordas finas. As abas React têm raio de 2 px e o mapa é enquadrado por colchetes em L. [Componentes React](src/app/App.tsx)
- O HTML/JS usa raio de 12 px nos cantos superiores da gaveta móvel. Marcadores e indicadores usam formas próprias para distingui-los dos controles. [Estilos HTML/JS](web/style.css)

## Components

- **Barra de camadas React.** Mantenha a ordem **Risco**, **Luz**, **Pedestres**. Alinhe ícone e rótulo lado a lado no telefone e empilhe-os no desktop. A seleção ilumina o ícone na cor da camada e reforça o traço inferior. Alvos de toque têm pelo menos 44 × 44 px. [Controles](src/app/components/MapWorkspace.tsx)
- **Filtros React.** O diálogo do mapa reutiliza os controles da aba **Dados**. O losango mostra a seleção. Mantenha ao menos um tipo e um período ativos. A seleção altera a leitura imediatamente. Só **Salvar filtros** solicita persistência local. [Filtros](src/app/MapFilters.tsx)
- **Legenda React.** Cabeçalho recolhível, identificação da fatia, rampa de intensidade, quatro faixas com limites numéricos, contagem e mediana. [RiskKey](src/app/components/MapWorkspace.tsx)
- **Inspeção do mapa React.** Com **Risco** ativo, o toque abre um popup que identifica a fatia carregada. Quando há uma amostra a até 500 m, a leitura inclui seu peso relativo e sua distância até o ponto tocado. [Inspeção](src/map/CrimeMap.js)
- **Questionário React.** Uma tela rolável agrupa o conteúdo em seções expansíveis. Opções selecionadas usam borda e fundo âmbar. O rodapé reúne as ações de pular, concluir e baixar uma cópia opcional. [Questionário](src/app/components/Questionnaire.tsx)
- **HUD e gaveta HTML/JS.** O HUD reúne marca e estado do sistema. A gaveta organiza camadas e filtros. Contadores, contexto e alertas têm áreas próprias. [Estrutura](web/index.html) · [Estilo CRT](web/style.css)
- **Botão e HUD Expo.** `ActionButton` define os estados normal, pressionado, desabilitado e de ação crítica. `Readings` reúne título e linhas de status dentro de uma moldura fina. O botão **PÂNICO** mantém sua posição e cor próprias. [ActionButton e Readings](mobile/src/components/Controls.tsx) · [Pânico](mobile/src/components/PanicButton.tsx)

## Dados, origem e estados

- Preserve a legenda no mapa e o painel de contexto no HTML/JS. Indique a fatia efetiva, a composição pelo maior peso ou a ampliação de um filtro indisponível. A ausência de amostra tem texto próprio.
- No mapa React e no iPhone, identifique a origem e a data de cada camada. Reserve o ciano para o caminho a pé. Use as [escalas compartilhadas](src/map/heatZones.js) para o Canvas e a legenda. **Risco** vai de âmbar a vermelho, **Luz** de violeta a branco frio e **Pedestres** de verde escuro a verde luminoso. Exiba uma superfície por vez, sem empilhar escalas. Mantenha o nome da camada, sua unidade e o período junto à cor. O campo de viagens a pé respeita as zonas OD. A suavização não ultrapassa áreas sem dados. Não mostre pinos simulados para representar contagens ou postes. Na falta de observações, informe a lacuna. Mantenha os pontos da sessão distintos do cadastro público.
- A rota selecionada é ciano contínuo. Uma alternativa usa tracejado âmbar. Mostre tempo, distância e cobertura na comparação. Use **Sugerida** apenas quando houver suporte para comparar. A indicação é uma estimativa. Exponha dados ausentes e mantenha o horário e os critérios acessíveis.
- O seletor de distrito e o botão de enquadramento permitem explorar a cidade sem GPS. A seleção de saída e destino tem prioridade sobre popups. Preserve o enquadramento e a rota em memória ao consultar **Apoio** ou **Dados**. Ao recalcular o enquadramento, mantenha os dois marcadores fora do painel de comparação.
- Em **Pontos de apoio**, repita os mesmos símbolos no mapa, nos filtros e na ficha. Use escudo âmbar para delegacias, cruz verde para urgências e pino lilás para pontos da sessão. Cada botão tem moldura quadrada, nome acessível e área de toque de pelo menos 44 × 44 px. Mostre o nome no mapa quando houver espaço. [Marcadores e ficha](src/app/components/SupportLayer.tsx) · [Estilo](src/styles/support.css)
- Quando alvos de toque se sobrepõem, reúna os serviços num marcador com os símbolos presentes e a contagem. O número abre uma lista de locais. Selecionar um local centraliza o mapa, destaca o ícone e abre a ficha no painel existente. Fechar pelo **X** devolve o enquadramento anterior. **Traçar rota até aqui** preenche o destino B e pede a saída A.
- Em **Paradas de ônibus**, reutilize o SVG frontal do ônibus em azul sobre a moldura escura. O número no canto indica a quantidade de paradas no grupo. Grupos com mais de oito paradas aproximam o mapa. Os menores e todos os grupos no zoom máximo abrem uma lista com nomes e códigos. O código distingue paradas no mesmo endereço. A ficha oferece uma rota a pé e identifica a origem do cadastro. [Agrupamento](src/map/supportGroups.js) · [Paradas](src/map/MarkerManager.js)
- Na lista de pontos, indique de onde vem a distância e permita solicitar a localização. Mensagens de validação aparecem junto ao campo ou ação correspondente. Identifique a origem dos pontos e evite inferir que um serviço está aberto ou que um lugar é seguro.
- No Expo, use o HUD existente para a origem do mapa e a permissão de alertas. O relato interno distingue pendência de envio e confirmação do servidor.

## Do's and Don'ts

- Preserve a paleta e a tipografia do cliente em que a mudança será feita. Reuse seus controles, painéis e navegação.
- Mantenha ruas, marcadores e legenda legíveis com o calor ligado. Use a escala da fatia para relacionar cor e intensidade.
- Use os espaços de status existentes para mudanças de dados. Reserve uma nova sobreposição para uma mudança visual aprovada.
- Verifique mudanças de interface no mapa com e sem calor, nos painéis de lista e no questionário. No React, inclua 320, 390 e 430 px em retrato e o painel lateral em desktop. No HTML/JS, confira os dois lados do breakpoint de 768 px. No Expo, confira as áreas seguras e o tamanho de texto aumentado. Teste GPS, filtros e alternância entre abas com o questionário aberto. Confira a largura de 390 pt do iPhone 12 e uma tela estreita de 320 pt.
