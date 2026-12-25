# Arquivo histórico da CET de 2019

Este conjunto deixou de alimentar o mapa e a comparação de rotas.
Consulte as [camadas atuais](README.md) para dados mais recentes.

O arquivo [footfall.json](footfall.json) reúne **contagens da CET-SP em 24 trechos
de 17 vias em 2019**. Cada ponto apresenta dois períodos
observados de três horas. As datas podem ser diferentes. O ponto no mapa indica
o trecho aproximado onde a equipe de campo fez a pesquisa.

A camada é histórica. Uma pessoa pode passar mais de uma vez. Os dados não
medem a ocupação atual, o número de pessoas únicas ou a segurança da rua.
Áreas sem marcador ficam sem informação. Não extrapole as contagens para outras
ruas, horários ou dias, nem some os dois períodos como se fossem um dia completo.

## Origem e contrato

Em 25/12/2026, a [lista oficial de Volumes e Velocidades da CET-SP](https://www.cetsp.com.br/consultas/relatorios-corporativos-%28estatisticas%29.aspx)
tinha 2019 como edição mais recente. A atualização da malha municipal preserva
o ano e os horários originais das observações.

A [CET-SP, Mobilidade no Sistema Viário Principal 2019, seção 4.3](https://www.cetsp.com.br/media/1113490/relatorio-msvp-2019-revisao-2-junho-22.pdf#page=30)
descreve as contagens por lado da via. O gerador lê as tabelas de [manhã,
páginas 158 a 165](https://www.cetsp.com.br/media/1113490/relatorio-msvp-2019-revisao-2-junho-22.pdf#page=158)
e [tarde, páginas 167 a 174](https://www.cetsp.com.br/media/1113490/relatorio-msvp-2019-revisao-2-junho-22.pdf#page=167)
na numeração do PDF. Os rankings de pico usam janelas distintas e ficam de
fora. A seção 4.3 e as tabelas enumeram 24 pontos, embora a seção 2.2 indique 23.

- `meta` identifica fontes, unidade de medida, licença das coordenadas e SHA-256
  do relatório. `count` informa o número de trechos em `points`.
- `name` e `segment` identificam a via e seus limites. As coordenadas
  `lat` e `lng` estão em graus decimais WGS84.
- `lines` contém as linhas recortadas do cadastro municipal. Cada linha é
  uma sequência de pares `[latitude, longitude]` em WGS84. O valor `[]` indica
  que o trecho só tem marcador e deve ficar fora das comparações de rotas.
  `meta.sites_with_lines` conta os trechos com pelo menos uma linha.
- `morning` e `evening` somam as passagens nas duas calçadas por período.
  Cada campo tem sufixos `Date` (AAAA-MM-DD), `Start` e `End` (HH:mm local).
- `hourly` contém as três contagens horárias da manhã e depois as três da tarde,
  somados os dois lados. A manhã começa às 7h. A tarde começa às 16h30 nos
  trechos 9, 10, 16 e 21, e às 17h nos demais.

## Comparação com o percurso a pé

Há **22 eixos em 20 trechos**. A comparação deve considerar o percurso que
acompanha a via no intervalo observado, em horário local de São Paulo. Um
cruzamento pontual ou a proximidade do marcador, por si só, não indicam que
o pedestre caminhará pelo trecho. Nos trechos 9 e 11, os dois eixos pertencem
à mesma contagem. Considere cada trecho uma única vez. As linhas representam
eixos viários e não permitem deduzir a localização exata da calçada nem a
posição dos pesquisadores.

O gerador une somente segmentos com extremidades coincidentes. Em cada eixo
contínuo, recorta o intervalo entre as interseções com as duas referências da
CET. Se uma rua transversal tem duas pistas, usa o menor intervalo válido
entre as referências. Preserva os vértices da via e não liga eixos separados.
Como controle de qualidade desta edição, descarta conectores de menos de 30 m,
trechos acima de 350 m ou desvios com comprimento maior que 1,4 vez a distância
direta entre as pontas.

## Localização, atribuição e licença

O [índice de trechos](../../tools/footfall/sites.csv) liga a ordem das tabelas
aos códigos municipais de via (`road`) e das duas referências (`start` e
`end`). O gerador consulta o [WFS do GeoSampa](https://wfs.geosampa.prefeitura.sp.gov.br/geoserver/geoportal/wfs?service=WFS&version=2.0.0&request=GetCapabilities),
camada `geoportal:segmento_logradouro`, em SIRGAS 2000 / UTM 23S. Calcula o
centro dos cruzamentos de cada referência com a via e converte o meio do trecho
para WGS84 com seis casas decimais.

- No trecho 3, as interseções pertencem ao mesmo entroncamento. Os conectores
  de cerca de 12 m ficam fora das comparações.
- No trecho 6, a Rua Manuel Pinto Guedes termina a cerca de 58 m do eixo da
  Estrada do M’Boi Mirim. A projeção é usada apenas para o marcador.
- No trecho 8, a CET identifica a passagem do viaduto sobre a avenida sem
  indicar dois limites distintos.
- No trecho 11, a CET usa a Rua Dr. Gabriel dos Santos e, na calçada ímpar à
  tarde, a continuação pela Rua Olímpia de Almeida Prado. O marcador representa
  o trecho comum até a Rua Lopes de Oliveira.
- No trecho 24, cada transversal termina em uma pista diferente da Av. Mal.
  Tito. Nenhum eixo contínuo conecta as duas referências no cadastro.

As coordenadas adaptadas da Prefeitura de São Paulo, GeoSampa, consultadas em
25/12/2026, são distribuídas sob [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/),
conforme a [licença municipal](https://prefeitura.sp.gov.br/web/licenciamento/w/licen%C3%A7a-para-uso-de-dados-do-geosampa).
Ao redistribuir, preserve a atribuição, a indicação das alterações e a licença.

## Reprodução

Na raiz do repositório, com Python 3.9 ou posterior e curl, execute os comandos
abaixo em um ambiente virtual. A execução normal baixa o relatório, confere
o SHA-256 antes de cruzar as tabelas com o índice e publica o JSON. Para
executar sem rede, acrescente `--pdf /caminho/relatorio.pdf` ao gerador.

```bash
python -m pip install pypdf==6.21.4
python tools/footfall/build.py
python -m unittest tools.footfall.test_footfall
```

Para atualizar também as coordenadas, os comandos abaixo consultam o cadastro
atual e reescrevem o índice e o JSON. Confira as alterações em `sites.csv`
porque a malha viária pode mudar. Se a CET atualizar o PDF, confira a edição,
as páginas, a sequência, os horários e as datas antes de trocar o hash.

```bash
python -m pip install shapely==2.0.7 pyproj==3.6.1
python tools/footfall/build.py --refresh-sites
python -m unittest discover -s tools/footfall
```
