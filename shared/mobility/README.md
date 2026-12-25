# Camadas urbanas de São Paulo

Os clientes React e Expo usam uma cópia local das bases abaixo. O botão **SP**
enquadra o município. O seletor no cabeçalho leva aos 96 distritos. Os filtros
de tipo e período afetam apenas os boletins. A camada de pedestres tem horários
próprios. Uma área sem marcadores não permite inferir ausência de iluminação,
movimento ou ocorrências.

| Camada | Origem e cobertura | Interpretação |
| --- | --- | --- |
| HEAT | SSP-SP, celulares subtraídos, janeiro a abril de 2026 | 41.731 BOs dentro da malha municipal do IBGE. As 5.000 amostras representam a densidade relativa da fatia. |
| SAFE | GeoSampa, 93 equipamentos da Polícia Civil e 52 unidades de urgência/emergência | Pontos de apoio cadastrados, sem confirmação de atendimento ou horários. Os pontos manuais duram a sessão. |
| LUZ | [GeoSampa e ILUME](lighting.md), 21/10/2026 | 662.945 registros agrupados em 617.154 posições. O cadastro não mede se a luminária está acesa. |
| BUS | GeoSampa, 22.367 paradas | Identificador e nome ou endereço, sem previsão de chegada. |
| FLUXO · Zonas | [Metrô · OD 2023](WALK_OD.md), entrevistas até maio de 2024 | Estimativa de partidas e chegadas a pé por km² em dia útil. Há amostra suficiente em 330 das 343 zonas, em 95 distritos, no dia completo. |
| FLUXO · Pontes | [Ciclocidade](COUNTS_SP.md), abril e maio de 2026 | 8.999 passagens em 17 pontes e viadutos, das 7h às 10h e das 17h às 20h. |
| FLUXO · Estações | [Metrô e CPTM](STATION_FLOW.md), novembro e outubro de 2026, respectivamente | 80 pares de estação e operadora. Média de entradas por dia com transferências. |
| ROTAS | [OSRM da FOSSGIS](https://routing.openstreetmap.de/about.html) com [dados do OpenStreetMap](https://www.openstreetmap.org/copyright) | Percursos a pé pela malha viária. O SAIFEN compara as opções no aparelho usando incidência de BOs, luz cadastrada e fluxo observado. |

**FLUXO** abre com dados de **PEDESTRES**. A visão **Zonas** aceita só
viagens inteiramente a pé (`walking_trip_ends`). **Pontes** usa somente
as colunas de pedestres (`pedestrian_crossings`). A visão **Estações**
identifica **PASSAGEIROS** separadamente e só aparece quando selecionada.
O volume de carros não entra nos mapas nem no cálculo de exposição.

Em **HEAT**, **LUZ** e **FLUXO** há uma superfície ativa por vez. As escalas
são independentes e o toque exibe a leitura do local. A pesquisa OD é
representada por área, sem inventar pontos intermediários ou trajetos.
Uma zona com menos de dez viagens na amostra fica sem cor nesse período.
As contagens de 2026 têm as próprias escalas. A mancha ao redor de uma
estação ou ponte ajuda a localizar a medição, sem estendê-la à vizinhança.
Nenhuma dessas fontes mede fluxo ao vivo. A [CET de 2019](footfall.md)
continua arquivada para reprodução histórica, fora do mapa e das rotas.

## Atualização dos cadastros

Na raiz, com o ambiente Python do pipeline ativo, execute o comando da base
desejada. Os geradores consultam fontes públicas. A pasta do aplicativo não
precisa de bibliotecas GIS. Não há download automático de boletins da SSP.

```bash
python tools/city-points.py
python tools/lighting.py
python tools/walk_od/build.py
python tools/counts_sp/build.py
python tools/station_flow/build.py
npm test
node tools/build-mobile-map.mjs
```

Veja as dependências de cada gerador nos links da tabela e o guia de
[atualização do KDE](../../docs/agents/heatmap-pipeline.md).
Reinicie o Metro após atualizar os arquivos. A CI usa os arquivos publicados
e testes locais, sem depender da disponibilidade dos portais.

### Origem das adaptações

Prefeitura de São Paulo, [GeoSampa](https://geosampa.prefeitura.sp.gov.br/),
via [WFS](https://wfs.geosampa.prefeitura.sp.gov.br/geoserver/geoportal/wfs?service=WFS&version=2.0.0&request=GetCapabilities).
Consulta em 25/12/2026. Segundo a [política municipal](https://prefeitura.sp.gov.br/web/licenciamento/w/licen%C3%A7a-para-uso-de-dados-do-geosampa),
as adaptações dos cadastros municipais são distribuídas sob
[CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/).
A data de extração em `meta.accessed` é distinta da data de vistoria.

- `support.json` reúne `equipamento_policia_civil` e
  `equipamento_saude_urgencia_emergencia`. Preserva o ID com prefixo da camada,
  o nome e o endereço disponível.
- `bus.json` preserva a ordem latitude, longitude, código e nome da parada
  de `ponto_onibus`. As coordenadas dos pontos são EPSG:4326 arredondadas a cinco
  casas decimais. A consulta verifica o total de registros informado pelo WFS.
- `districts.json` simplifica apenas para navegação os polígonos de
  `distrito_municipal` com tolerância de 0,00008°. Há um ponto interno de
  referência para cada atalho. A indicação do distrito é aproximada na divisa.
  A CLI recorta os BOs com a [malha do IBGE de código 3550308](https://servicodados.ibge.gov.br/api/v3/malhas/municipios/3550308?formato=application%2Fvnd.geo%2Bjson&qualidade=maxima).

## Como são comparados os percursos a pé

Depois da confirmação, o [roteador de pedestres](https://project-osrm.org/docs/v5.24.0/api/#route-service)
recebe os extremos e um pedido de até duas alternativas. Se houver só um
caminho viável, com cobertura de BOs suficiente e entre 250 m e 12 km,
o SAIFEN pode procurar uma segunda opção por uma parada pública em outra via.
O app escolhe uma parada próxima à parte intermediária do percurso, com base
na incidência local, na iluminação, no fluxo e na distância extra. A parada
serve apenas como referência geográfica. O segundo trajeto também precisa
ser confirmado pelo roteador de pedestres. Um erro nessa tentativa preserva
o primeiro caminho.

O app compara no máximo três caminhos. Descarta variações de até 35 m,
ramais que apenas retornam à rota original e desvios que ultrapassem 35%
ou 900 m adicionais em relação à opção mais curta recebida. Se restar uma
única opção ou alguma rota elegível tiver menos de 85% de cobertura da
grade, mostra essa limitação e não recomenda uma por segurança.

### Leituras e critérios

O [comparador local](../../src/map/routeExposure.js) fragmenta cada segmento
da geometria em partes de até 20 m. Consulta o ponto médio de cada parte,
pondera pela extensão e multiplica a média pelo comprimento do OSRM.
A hora de passagem é estimada pela fração percorrida e a duração total,
a partir da saída em São Paulo. O usuário pode mudar a hora antes de calcular.

- **Incidência** usa a [grade KDE geral](../README.md#heatmap_gridjson)
  independentemente dos filtros visuais. A interpolação entre centros vizinhos
  ignora células mascaradas. Só há cobertura se o centro da própria célula
  estiver dentro do município e a até 500 m de um BO. O erro espacial do
  centro em relação à posição real pode chegar a cerca de 220 m. A distância
  de incidência alta considera o percentil 90 da amostra geral ou superior.
- **Luz** mede a extensão com uma posição de iluminação cadastrada a até 35 m.
  Vários postes no mesmo ponto não ampliam o benefício. A base não registra
  funcionamento, iluminância ou barreiras físicas.
- **Fluxo** usa somente as [contagens de 2026](COUNTS_SP.md) nos 14 locais
  com eixo confirmado. Exige passagem a até 25 m do eixo medido, direção
  compatível e horário dentro do turno. A taxa média por hora é o total do
  turno dividido por três. A tela pondera a média pela extensão medida e
  informa a cobertura em metros. Uma via transversal não herda a contagem.
- **Contexto das zonas** em "Trajeto e critérios" indica a média das
  densidades da OD, ponderada por extensão coberta no período de seis horas
  da passagem estimada. A OD não identifica as calçadas usadas. Nem as
  viagens por zona nem as entradas de estações dão bônus à rota.

Para cada parte, o custo por metro é
`0,28 + 0,72 × log(1 + 30 × KDE) / log(31) − luz − fluxo`.
Sem dado de BO, usa-se o custo máximo de incidência para não favorecer
lacunas. O benefício de luz é 0,18 entre 18h e 6h e 0,07 no restante
do dia. O de fluxo é proporcional às passagens por hora, até 0,06 a partir
de 1.500 passagens/h. Sem registro de luz ou medição de pedestres, o
respectivo benefício é zero. A ausência de registro não comprova escuridão
ou rua vazia. A opção mais curta prevalece se a redução estimada não superar
2%. Empates não recebem o rótulo de menor exposição.

Os pesos, horários e limites são heurísticas de produto. Não foram calibrados
com desfechos individuais. Mais pedestres e luminárias próximas não garantem
segurança. O resultado depende das alternativas disponíveis e da cobertura
histórica. Não representa uma probabilidade de crime ou um ótimo global na
rede viária.

## Transporte, privacidade e limites

O mapa solicita imagens da área visível ao [OpenStreetMap](https://operations.osmfoundation.org/policies/tiles/).
O serviço de rotas recebe origem e destino arredondados a cinco casas
apenas ao tocar em **Calcular a pé** e registra o pedido em seus logs.
Uma segunda consulta pode incluir a posição de uma parada pública, com ajuste
de até 40 m à via. Horário de saída, contagens e avaliação ficam no aparelho.
O SAIFEN não persiste a rota, não envia o histórico do acelerômetro e não
inclui as coordenadas na telemetria dessa consulta. O servidor pode ajustar
origem e destino em até 100 m à via. Erros não geram trajetos sintéticos.

O cliente limita as consultas ao OSRM a uma por segundo. O serviço público
é voltado ao uso leve. Para escalar a vários usuários simultâneos, provisione
um servidor com perfil pedestre e ajuste o endereço e a política de segurança
do documento embarcado. As amostras em `web/test/fixtures/`
preservam a geometria e os campos usados das respostas reais em 25/12/2026,
entre Sé e República (direta e por ponto intermediário) e entre as avenidas
Doutor Arnaldo e Angélica. © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), ODbL.
