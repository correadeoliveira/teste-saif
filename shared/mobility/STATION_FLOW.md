# Movimento nas estações de São Paulo

O arquivo `station_flow.json` traz uma média diária de entradas em estações
no município de São Paulo. As operadoras publicam totais mensais, incluindo
integrações. Uma mesma pessoa pode gerar mais de uma entrada. Não há
informação de hora, lotação atual ou passagem nas calçadas próximas.

## O que cada fonte mede

Consultamos os portais em 25/12/2026 e usamos o último mês completo disponível
em cada arquivo.

| Operadora | Mês | Linhas incluídas | Registros |
| --- | --- | --- | ---: |
| [Metrô](https://transparencia.metrosp.com.br/dataset/demanda) | novembro de 2026 | 1, 2, 3 e 15 | 62 |
| [CPTM](https://www.cptm.sp.gov.br/cptm/transparencia/operacao/) | outubro de 2026 | 10, 11, 12 e 13 | 18 |

**Metrô.** Usamos o total mensal de cada estação no
[CSV de entradas diárias](https://transparencia.metrosp.com.br/sites/default/files/Entrada%20de%20Passageiros%20por%20Esta%C3%A7%C3%A3o%20-%20Di%C3%A1ria%20-%202026_8.csv),
publicado em milhares com uma casa decimal. As notas do arquivo incluem
transferências em Luz e Santa Cruz na linha 1, Consolação, Chácara Klabin
e Tamanduateí na 2, República, Palmeiras-Barra Funda, Brás, Corinthians-Itaquera
e Tatuapé na 3. O total foi multiplicado por mil e dividido por 30 dias.
O arredondamento da fonte limita a precisão da média.

**CPTM.** No PDF de outubro do
[arquivo de embarcados acumulados](https://www.cptm.sp.gov.br/dx/api/dam/v1/collections/da14058d-bdcb-4734-b2bb-4c81c00238b7/items/0eb3cb6b-d100-4b28-a99c-158d28a1f1b3/renditions/68649cab-f144-4156-bb9d-5fa090a05874?binary=true),
usamos a coluna **Total Entradas** (penúltima). Ela soma gratuidades do SBE,
pagantes, a categoria de integração Metrô-V4-VM e não tarifados. A última
coluna informa embarcados e pode diferir. A CPTM rateia valores em estações
com mais de uma linha. Somamos as parcelas das linhas da mesma estação antes
de dividir por 31 dias. Por exemplo, Palmeiras-Barra Funda teve 4.752.578
entradas na parcela da linha 10 e 1.393.236 na da linha 11. A média foi de
198.252 entradas por dia.

## Interpretação e cobertura

- A chave é o par `operator` e `name`. Os 80 registros incluem complexos com
  duas operadoras. Em Luz, por exemplo, existem dois registros para períodos
  diferentes. Somá-los pode contar uma transferência duas vezes.
- `daily` é a média aproximada de entradas por dia corrido, com fins de semana
  e feriados. `month` identifica o período. `lines` contém as linhas medidas.
  Outras operadoras e linhas ficam fora do recorte.
- `lat` e `lng` vêm das camadas `estacao_metro` e `estacao_trem` do
  [GeoSampa](https://geosampa.prefeitura.sp.gov.br/), via WFS em EPSG:4326.
  A posição representa a estação. Para uma integração da mesma operadora,
  usamos o centro dos pontos das linhas. Pontos duplicados idênticos contam
  uma única vez. A camada não localiza portões individualmente.
- A [lista de correspondências](../../tools/station_flow/sites.csv) seleciona
  apenas estações da capital, alinhando os nomes do GeoSampa às
  [siglas oficiais do Metrô](https://transparencia.metrosp.com.br/sites/default/files/Sigla%20das%20Esta%C3%A7%C3%B5es_1.pdf)
  e à grafia do relatório da CPTM.

## Reprodução

Na raiz, com Python e curl, instale o leitor de PDF em um ambiente virtual e
guarde uma cópia dos quatro arquivos de origem. O script salva os SHA-256
dos arquivos em `meta.sha256`. Os serviços podem substituir versões no
mesmo endereço. Guarde a cópia para reproduzir a versão exata sem rede.

```sh
python -m pip install pypdf==6.21.4
python tools/station_flow/build.py --snapshot /tmp/saifen-stations
python tools/station_flow/build.py --snapshot /tmp/saifen-stations --offline --output /tmp/replay.json
cmp /tmp/replay.json shared/mobility/station_flow.json
python -m unittest tools.station_flow.test_station_flow
```

Para atualizar o período, confira os endereços em `SOURCES`, altere `MONTHS`
e verifique as notas das duas fontes. Confira o recorte municipal e valide
amostras nos relatórios originais antes de atualizar os testes. A leitura
exige mês completo e totais compatíveis por linha. Os testes usam apenas a
biblioteca padrão do Python e o JSON publicado.
