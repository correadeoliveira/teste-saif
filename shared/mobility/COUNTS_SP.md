# Contagens de pedestres em pontes e viadutos de São Paulo

O arquivo [counts_sp.json](counts_sp.json) contém **8.999 passagens em 17
travessias** observadas pela [Ciclocidade](https://www.ciclocidade.org.br/noticias/monitoramento-viagens-em-bicicleta-ciclocidade/)
entre 21 de abril e 12 de maio de 2026. Foram registradas 3.961 passagens
das 7h às 10h e 5.038 das 17h às 20h. Há uma data de observação por local.
As contagens cobrem nove pontos da zona oeste, quatro da leste, dois do
centro e dois da sul, segundo as regiões adotadas pela pesquisa.

O [relatório, seção 5.8](https://www.ciclocidade.org.br/wp-content/uploads/2026/12/WEB-Relatorio-de-monitoramento-de-viagens-em-bicicleta-Ciclocidade.pdf#page=58)
alerta para a distribuição desigual dos locais. Somente 17 dos 216 locais
do projeto têm contagens de pedestres. O [anexo V](https://www.ciclocidade.org.br/wp-content/uploads/2026/12/WEB-Relatorio-de-monitoramento-de-viagens-em-bicicleta-Ciclocidade.pdf#page=94)
permite conferir os dois turnos de cada travessia. As contagens de bicicletas
e outros modos ficam fora deste conjunto. O total de passagens pode incluir
a mesma pessoa mais de uma vez. Não há leitura ao vivo, perfil por hora,
estimativa para o dia inteiro ou base para extrapolar às ruas do entorno.

## Contrato

- `meta.morningStart`, `meta.eveningStart` e `meta.durationMinutes` usam minutos.
  Os inícios contam a partir da meia-noite de São Paulo. Os dois intervalos
  incluem a hora inicial e excluem a final.
- Cada item de `sites` tem código, nome, data em AAAA-MM-DD e coordenadas
  WGS84 (`lat` e `lng`) do ponto de referência da pesquisa. Os totais
  `morning` e `evening` somam ambos os sentidos da travessia em cada turno.
  Uma média por hora, se usada, é o total do turno dividido por três.
- `axes` contém linhas com vértices em pares de latitude e longitude.
  Só use uma contagem por local mesmo quando houver duas pistas ou calçadas.
  A geometria auxilia a distinguir a travessia de ruas transversais ou
  paralelas. Não identifica o andar de uma via, a calçada exata do pesquisador
  ou toda a extensão percorrida pelos pedestres.

## Como reproduzir

Na raiz, use o ambiente Python do pipeline com Shapely 2 e o comando `curl`.
O [gerador](../../tools/counts_sp/build.py) baixa apenas os dois arquivos da
[pasta de dados abertos da Ciclocidade](https://drive.google.com/drive/folders/1gdh0z9vyM-faJnPR3ZvUDZA5khNFYszn)
e valida os SHA-256 de `03_documentacao/checksums_sha256.txt`. Para executar
offline, passe `--source-dir` com a pasta que contém os dois arquivos originais.

```bash
python tools/counts_sp/build.py
python -m unittest tools.counts_sp.test_counts
```

O gerador cruza `01_tabulares/pedestres_2026.csv` e
`02_geoespacial/locais_23_26_completo.geojson` por `codigo_local` e `cd_local`.
Ele separa a linha de totais, verifica os sentidos e os turnos e confere as
somas com a tabela 17 do relatório. A grafia de “Viadulto” foi corrigida
para “Viaduto” em ZC1-006. As datas correspondem às fichas de pedestres.

O [recorte do OpenStreetMap](../../tools/counts_sp/bridges.json) organiza os
vértices originais por código da travessia e identificador de via OSM.
Em 25/12/2026 foram consultadas via [Overpass](https://overpass.kumi.systems/api/interpreter)
as vias com `highway` e `bridge` em um raio inicial de 85 m de cada local.
Foram selecionados eixos por nome da estrutura, geometria e alinhamento
das calçadas, excluindo pistas com acesso a pé explicitamente proibido.
O gerador aceita distâncias de até 25 m entre o ponto e o eixo e conserva
no máximo 55 m em cada direção ao longo da linha, sem unir pistas.
O recorte contém 27 linhas em 14 travessias. As pontes do Jaguaré, João Dias
e Socorro estão no mapa com `axes: []` porque os eixos ficaram além de 25 m.
Essas três contagens não entram na comparação de trajetos por eixo.

## Atribuição

Ciclocidade, 2026. *Monitoramento de Viagens em Bicicleta na cidade de São Paulo*,
dados abertos, Termo de Fomento nº 24/SMT/2025. Geometrias de travessia
© [OpenStreetMap contributors](https://www.openstreetmap.org/copyright).
Os dados adaptados são disponibilizados sob
[Open Database License 1.0](https://opendatacommons.org/licenses/odbl/1-0/).
