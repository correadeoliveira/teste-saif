# JetBrains Mono

O mapa usa uma cópia local da [JetBrains Mono](https://github.com/JetBrains/JetBrainsMono)
para funcionar sem acesso ao Google Fonts. O arquivo variável em WOFF2 inclui
os pesos de 400 a 700, a acentuação do português e os símbolos da interface.

Copyright 2020 The JetBrains Mono Project Authors (https://github.com/JetBrains/JetBrainsMono)

A [SIL Open Font License 1.1](OFL.txt) acompanha a fonte. O texto da
[licença original](https://github.com/google/fonts/blob/main/ofl/jetbrainsmono/OFL.txt)
foi preservado na íntegra.

## Como gerar a cópia local

Baixe o [TTF variável do Google Fonts](https://raw.githubusercontent.com/google/fonts/main/ofl/jetbrainsmono/JetBrainsMono%5Bwght%5D.ttf)
como `JetBrainsMono.ttf`. O arquivo de origem é a versão 2.211, com SHA-256
`48715a42ec242c21e9f02692891e147d022299a52e48d5e413e1a942193ffeda`.
Em uma pasta temporária, use FontTools 4.60.2 com suporte a Brotli.

```sh
fonttools varLib.instancer --no-recalc-timestamp JetBrainsMono.ttf wght=400:700 -o mono.ttf
fonttools subset mono.ttf --flavor=woff2 --name-IDs+=13,14 \
  --unicodes=U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0300-036F,U+2000-206F,U+20AC,U+2122,U+2190-2193,U+2212,U+2215,U+2500,U+2550,U+25BE,U+25C6-25C7,U+25CE-25CF,U+26A0,U+FEFF,U+FFFD \
  --output-file=jetbrains-mono-latin-variable.woff2
```

A cópia distribuída tem 31.520 bytes e SHA-256
`b27e02b8ab504d778348a211a2827cfba9c240d2fc336baad47a1e89e2324ff9`.
