# Iluminação pública de São Paulo

O arquivo `lighting.json` reúne o [cadastro de iluminação pública da Prefeitura de São Paulo](https://prefeitura.sp.gov.br/w/noticia/portal-geosampa-confira-os-pontos-de-iluminacao-publica-modernizados-com-tecnologia-de-led), publicado no GeoSampa por SMUL/ILUME.
O índice mostra onde há luminárias cadastradas. A base não informa se estão
acesas, a iluminância da via ou a segurança do trajeto. Uma área sem pontos
pode representar ausência de dados.

A carga municipal de 21/10/2026 foi consultada em 25/12/2026. Os 662.945
registros da camada `geoportal:iluminacao_publica` indicavam LED. Ao arredondar
as coordenadas a cinco casas decimais e agrupar as coincidentes, restaram
617.154 posições distintas no município. A data de carga não indica a última
vistoria de cada luminária.

## Precisão para consultas de rota

Na segunda coleta de 25/12/2026, as 23 páginas do WFS produziram o mesmo
SHA-256 e um índice idêntico byte a byte. A comparação das coordenadas brutas
com a saída de `queryLighting` encontrou as 662.945 linhas representadas.

| Etapa | Posições distintas | Registros agrupados nesta etapa |
|---|---:|---:|
| Coordenadas originais da fonte | 618.522 | 44.423 |
| Arredondamento a cinco casas | 617.154 | 1.368 |

Na Rua Formosa, por exemplo, [13 registros consecutivos do GeoSampa](https://wfs.geosampa.prefeitura.sp.gov.br/geoserver/geoportal/wfs?service=WFS&version=2.0.0&request=GetFeature&typeNames=geoportal:iluminacao_publica&count=13&startIndex=12901&sortBy=cd_identificador_iluminacao_publica&outputFormat=csv&srsName=EPSG:4326)
compartilhavam a placa IP0674026 e as mesmas coordenadas. Para comparar
trajetos, conte a proximidade de locais distintos. Usar o número de registros
daria peso extra a esse único local.

O arredondamento deslocou cada marca em até 0,76 m. A maior distância entre
duas posições diferentes agrupadas na mesma marca foi de aproximadamente
1,34 m. As médias dos deslocamentos com sinal ficaram abaixo de 3 mm em cada
eixo. Esses valores medem somente o efeito da compactação. A precisão de
campo do cadastro e a iluminação efetiva da calçada permanecem desconhecidas.

## Atribuição e licença

Prefeitura de São Paulo · GeoSampa / SMUL/ILUME · Iluminação pública.
Conforme a [política municipal de uso do GeoSampa](https://prefeitura.sp.gov.br/web/licenciamento/w/licen%C3%A7a-para-uso-de-dados-do-geosampa),
o índice adaptado é distribuído sob [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/).
Ao redistribuir o índice, preserve a atribuição e a licença e sinalize as
alterações. O SAIFEN usa uma seleção de campos, reprojeção para EPSG:4326,
arredondamento, agrupamento por posição e codificação espacial.

## Atualização pela CLI

Na raiz, com Python 3.9 ou posterior e curl, execute o primeiro comando para
baixar a camada completa e guardar as páginas em um diretório novo. Sem
`--save-pages`, o gerador processa as páginas sem gravar os CSVs.
Os comandos seguintes reproduzem a publicação sem rede e conferem o resultado.

```bash
python3 tools/lighting.py --save-pages /tmp/saifen-ilume
python3 tools/lighting.py --offline /tmp/saifen-ilume --output /tmp/ilume-replay.json
cmp shared/mobility/lighting.json /tmp/ilume-replay.json
python3 -m unittest tools.lighting_test
node --test web/test/lighting.test.mjs
```

O [serviço WFS](https://wfs.geosampa.prefeitura.sp.gov.br/geoserver/geoportal/wfs?service=WFS&version=2.0.0&request=GetFeature&typeNames=geoportal:iluminacao_publica&resultType=hits)
informa a contagem e a data de consulta. O gerador solicita páginas de 30.000
registros ordenadas pelo identificador, verifica tamanho de cada página,
ordem estritamente crescente dos IDs, órgão, data de carga e coordenadas.
Falhas preservam a publicação anterior. O campo `meta.source_sha256` identifica
a concatenação, em ordem de consulta, das páginas CSV descomprimidas com os
respectivos cabeçalhos. A fonte é atualizada pela Prefeitura, por isso a
reprodução exata de uma carga anterior requer as páginas salvas.

## Consulta no mapa

O arquivo contém metadados, uma tabela de tecnologias e 1.240 células ocupadas
de 0,01°. Cada chave é o par de índices inteiros de latitude e longitude,
calculados por divisão com arredondamento para baixo. A cadeia Base64 de cada
célula guarda três bytes por posição, em ordem de byte mais significativo
primeiro. São quatro bits para o índice da tecnologia e dez por deslocamento
de latitude e longitude em unidades de 0,00001°. Tecnologias diferentes no
mesmo local compartilham a posição com os nomes combinados.

`queryLighting`, em `shared/web/lighting.js`, mantém a contagem exata de
posições mesmo quando o limite de pontos da consulta é excedido. O mapa
processa as posições sem criar marcadores individuais. Até o zoom 12, agrupa
os locais em células de 0,002° e usa os totais para a densidade. Nos zooms
13 e 14 usa as posições cadastradas com raio visual de 88 m e 56 m.
A partir do zoom 15 o raio visual é de 35 m. A intensidade representa
concentração de locais cadastrados, não o alcance do facho de luz.
O toque mostra a quantidade em 100 m e a tecnologia da posição mais próxima.
Nenhum dado de localização do usuário é enviado ao GeoSampa.
