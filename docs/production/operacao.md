# Entrega e recuperação do piloto web

A entrega do piloto tem aprovação própria. Criar uma branch, executar os testes ou integrar código não constitui autorização para publicar. O piloto oferece consulta preventiva e sincronização opcional de um resumo cifrado. Não aciona serviços de emergência.

## Verificar localmente

Prepare as dependências descritas no [guia do piloto](README.md#reproduzir-com-segurança). Use dados sintéticos e emuladores acessíveis somente pelo computador de teste. Não use contas, arquivos de configuração ou credenciais de produção.

Na raiz do repositório, execute os testes do app e do piloto.

```sh
npm test
npm --prefix mobile test
npm run pilot:check
```

O último comando inicia e encerra os emuladores. Para explorar a interface manualmente, use `npm run pilot` em uma execução separada. A simulação dos provedores sociais pode consultar bibliotecas públicas do navegador. Ela não comprova a entrega de e-mails nem a autenticação de uma conta externa.

| Verificação | Critério para avançar |
|---|---|
| Consulta | Abrir o mapa sem login, aplicar filtros e verificar o rótulo acessível para zero, um e vários resultados. |
| Autorização | Com duas identidades fictícias, confirmar isolamento, expiração e revogação. Verificar a recusa de listagens e de gravações fora do contrato. |
| Sincronização | Abrir o resumo em duas sessões. Para duas gravações sobre a mesma revisão, aceitar no máximo uma. Recusar a chave incorreta. |
| Recuperação | Exportar e importar com a mesma identidade e chave. Testar perda de conexão, exclusão e encerramento de sessão. |
| Privacidade | Negar o sensor e ocultar a aba. Conferir a interrupção da leitura, o conteúdo enviado e a ausência de dados pessoais nos registros de teste. |

O [workflow de emuladores](../../.github/workflows/pilot-ci.yml) é manual. Consulte também o [modelo de ameaças](teste-saif-threat-model.md). Falhas de autorização, integridade ou privacidade interrompem a entrega.

## Verificar a versão arquivada

O [manifesto de 26/12/2026](20261226.sha256) descreve os cinco arquivos públicos e os dois arquivos de configuração da entrega arquivada em `archive/firebase-20261226`. Os hashes correspondem aos arquivos gerados com a configuração específica daquela versão. O build dos emuladores usa valores diferentes.

Para conferir uma cópia privada do pacote, execute o comando abaixo na raiz do repositório. Defina `RELEASE_DIR` como o diretório do pacote restaurado, separado do checkout.

```sh
manifest="$PWD/docs/production/20261226.sha256"
(cd "${RELEASE_DIR:?}" && shasum -a 256 -c "$manifest")
```

## Preparar uma versão

1. Identifique a revisão e o destino da entrega. Confira os [limites de custo](custos.md), os requisitos de privacidade, a retenção e a capacidade de atender solicitações de exclusão. Mantenha as decisões administrativas em registro restrito.
2. Gere um diretório novo com o [empacotador do piloto](../../tools/pilot/build.mjs). Guarde a configuração específica do ambiente fora do Git. A saída deve incluir apenas o site em `public/`, as regras, a configuração de hospedagem e o manifesto de integridade. O orçamento do site é de até 12 arquivos e 1.500.000 bytes.
3. Confira `shasum -a 256 -c SHA256SUMS` na raiz do pacote e verifique separadamente se há arquivos extras. Compare o manifesto com uma referência de confiança. Revise as fontes municipais, as licenças, as origens permitidas e os cabeçalhos de segurança.
4. Antes de promover a versão, valide a compatibilidade das regras com os clientes atual e anterior. Reserve uma cópia recuperável da versão anterior. A publicação requer autorização específica para o destino e a revisão. Distribua somente o conteúdo de `public/` como site.
5. Após uma entrega autorizada, compare os arquivos servidos e os cabeçalhos com o pacote aprovado. Valide a consulta pública. Qualifique o fluxo de contas, permissões e recuperação em ambiente de teste isolado, inclusive em aparelho físico. Registre separadamente o que o teste local não cobriu.

## Observabilidade e resposta

Use contagens agregadas, medições sintéticas e o estado da versão. Mantenha fora dos logs e dos artefatos de CI os identificadores de conta, endereços de rede, pesquisas, leituras de sensores, chaves, tokens e capturas de sessões. O provedor pode tratar metadados próprios.

| Indicador | Meta proposta | Resposta |
|---|---|---|
| Acesso ao perfil | Em 28 dias, pelo menos 98% das tentativas sintéticas elegíveis concluem leitura e abertura em até 8 s. Contar falhas de rede e tempo esgotado. | Após duas falhas consecutivas, pausar a expansão e revisar a disponibilidade e o consumo. |
| Integridade | Todos os testes de isolamento, concorrência, revogação e restauração passam em cada candidato. | Interromper a promoção ao primeiro desvio. Priorizar a proteção dos perfis. |
| Consulta | Os controles respondem em até 4 s em 95% dos testes, com pelo menos 100 medições por versão em rede móvel. | Verificar o tamanho do pacote e repetir os testes nos navegadores avaliados. |
| Consumo | Acompanhar a utilização diária e a projeção mensal de cada franquia. | Pausar convites a 70% e suspender a função afetada a 90%. Manter o limite de custo. |
| Retenção | Nenhum perfil órfão ou vencido há mais de 24 horas. | Suspender novas admissões até regularizar o expurgo. Registrar apenas o total. |

As metas servem para orientar a avaliação. Marque como inconclusiva qualquer janela com amostra insuficiente.

## Exportar, recuperar e reverter

- **Pacote do site.** Conserve as duas últimas versões aprovadas em armazenamento privado por até 30 dias, com as revisões e os manifestos. Teste a restauração em diretório vazio. Compare os hashes com uma referência independente e confira a lista completa de arquivos.
- **Reversão.** Em incidente de privacidade, priorize a suspensão do acesso afetado. Para uma regressão de interface, selecione a última versão compatível e valide o pacote antes de autorizar a reversão. O histórico do Hosting só recupera o site. Avalie separadamente as regras, as identidades e os documentos. Preserve exclusões e revogações. Repita as verificações de integridade e acesso.
- **Resumo individual.** A pessoa exporta a cópia cifrada em Perfil e guarda a chave separadamente. A importação exige a mesma identidade e a chave correta. Uma exportação não recupera uma conta excluída. A perda da chave pode impedir a recuperação de todo o resumo.
