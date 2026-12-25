# Viagens a pé por zona de São Paulo

A [Pesquisa Origem e Destino 2023 do Metrô](https://www.metro.sp.gov.br/pesquisa-od/)
reuniu entrevistas de agosto de 2023 a maio de 2024. A camada representa
**partidas e chegadas de viagens a pé por km² em um dia útil típico**. Ela
indica onde essas viagens costumam começar e terminar. Os caminhos entre os
dois pontos são desconhecidos. A pesquisa não mede presença atual, passagens
por uma calçada, pessoas distintas nem condições de segurança.

O [relatório do Metrô, pp. 195 e 198](https://transparencia.metrosp.com.br/sites/default/files/MetroSP_OD2023_Ebook_V10_compacto.pdf#page=195)
define a zona OD como a menor unidade de representação estatística. A OD
inclui caminhadas até o trabalho ou a escola de qualquer extensão. Para
outros motivos, só entram trajetos superiores a 500 m. Caminhadas de acesso
ao transporte coletivo ficam de fora desta camada.

## Cobertura e leitura

O recorte preserva as 343 zonas dos 96 distritos da capital. São 20.091
viagens amostrais com pelo menos uma ponta no município. Depois da expansão
pelos pesos da pesquisa, o resultado é de 5.515.179 partidas e 5.517.064
chegadas a pé em dia útil. A diferença decorre das viagens entre municípios.
Uma viagem dentro da capital entra em ambos os totais. Somar esses dois
números não fornece a quantidade de viagens.

| Recorte local | Zonas com pelo menos 10 viagens amostrais |
| --- | ---: |
| Dia inteiro | 330 |
| 0h às 6h | 2 |
| 6h às 12h | 308 |
| 12h às 18h | 314 |
| 18h às 24h | 197 |

O corte de dez observações é uma cautela para a visualização. Não estabelece
uma margem de erro. Nesse recorte diário há dados em 95 distritos. Marsilac
tem seis viagens amostrais. Nove zonas da cidade não têm nenhuma observação
a pé. Amostragem insuficiente não indica que uma área esteja vazia. Em
especial, a madrugada tem pouca informação para comparar trajetos.

## Origem e processamento

O gerador lê o [anexo oficial do Metrô revisto em 19/02/2025](https://transparencia.metrosp.com.br/dataset/pesquisa-origem-e-destino-2023-anexos/resource/04bd5c3a-1391-4c33-bda7-6feb3d500c16).
O ZIP contém os arquivos de banco, dicionário, tabelas e limites. O SHA-256
registrado no script e em `meta.sha256` identifica a revisão exata. Uma
mudança no ZIP interrompe a publicação para revisão do dicionário.

1. Nas zonas `Zonas_2023`, a capital corresponde a `NumeroMuni = 36`.
   O gerador usa a área publicada em `Area_ha_2`, convertida para km².
2. No banco `Banco2023_divulgacao_190225.dbf`, seleciona `MODOPRIN = 17`
   conforme o dicionário `Layout_BD_OD2023_190225.xlsx`. Exige também
   `MODO1…MODO4 = (17, 0, 0, 0)` para cada viagem selecionada. Assim, um
   trajeto misto com carro, ônibus ou outro modo interrompe a publicação
   se tiver sido classificado como exclusivamente a pé. Soma `FE_VIA` por
   origem (`ZONA_O`, `H_SAIDA`) e destino (`ZONA_D`, `H_CHEG`) separadamente.
   Cada ponta dentro do município é válida, inclusive em viagem intermunicipal.
3. Compara as 686 somas diárias com a coluna **A pé** das tabelas oficiais
   16 e 21 antes de arredondar. Calcula a densidade com os valores originais.
4. Repara autointerseções, retém o componente principal em Marsilac e
   simplifica as divisas compartilhadas em conjunto com tolerância de 8 m
   no sistema do arquivo `.prj` (Córrego Alegre UTM 23S). A transformação
   para WGS 84 conserva cinco casas decimais. O gerador rejeita geometrias
   inválidas, sobreposições e alterações de área superiores a 1,5% na
   simplificação. As divisas são aproximadas.

O arquivo `walk_od.json` contém somente agregados e limites de zonas.
Cada item de `zones` inclui identificador, nome, distrito, `areaKm2` e
`rings` com pares `[latitude, longitude]`. As métricas diárias também
aparecem em `periods`, na ordem indicada por `meta.periodStartHours`.
Os intervalos incluem a hora inicial e excluem a final.

- `departures` e `arrivals` são estimativas expandidas, arredondadas em
  separado. Pequenas diferenças ao somar os períodos são esperadas.
- `density` é a soma das duas estimativas antes do arredondamento, dividida
  pela área da zona.
- `samples` conta as viagens amostrais distintas com partida ou chegada na
  zona durante aquele recorte. Uma viagem intrazonal soma uma observação
  ao dia, mesmo que atravesse dois períodos. Em `meta.samples`, cada viagem
  entra uma única vez em toda a capital.

## Reprodução

Na raiz do repositório, com o ambiente Python do pipeline ativo, instale os
dois leitores adicionais apenas para a geração. O comando padrão baixa o
ZIP de cerca de 189 MiB do Metrô em pasta temporária. Para reutilizar um
arquivo verificado, passe `--archive /caminho/Site_190225_PesquisaOD2023.zip`.

```bash
python -m pip install pyshp==2.3.1 pyproj==3.6.1
python tools/walk_od/build.py
python -m unittest tools.walk_od.test_walk_od
node tools/build-mobile-map.mjs
```

Os testes dos agregados e do arquivo publicado usam apenas a biblioteca
padrão do Python. Não há download durante os testes ou a execução do app.
