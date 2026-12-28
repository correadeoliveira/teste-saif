# Modelo de ameaças do piloto web

O piloto permite consultar locais de apoio sem login. O perfil opcional sincroniza preferências e um resumo cifrado de movimento. O resumo merece proteção mesmo cifrado. O movimento não serve como prova de identidade nem como acionamento de emergência.

## Escopo e limites de confiança

O modelo cobre o [cliente web](../../src/pilot/main.tsx), o pacote estático, a autenticação, a sincronização, a exportação e a exclusão. O aplicativo Expo, o processamento das ocorrências e o banco de relatos têm ciclos de entrega próprios.

```mermaid
flowchart TD
  H[Hospedagem] -->|Site e diretório público| B[Navegador]
  S[Sensor] -->|Leitura autorizada em memória| B
  B <-->|Autenticação| A[Serviço de identidade]
  B <-->|Resumo cifrado e revisão| R[Regras de acesso]
  R <--> D[(Documentos)]
  B <-->|Arquivo cifrado| F[Armazenamento do titular]
```

A busca ocorre no aparelho. O navegador processa as amostras e cifra o resumo antes do envio. A autenticação identifica a conta. As [regras de acesso](../../tools/pilot/firestore.rules) verificam a autorização de cada operação. Funções administrativas exigem controle de acesso próprio e privilégios mínimos.

O modelo distingue visitantes, titulares de contas, pessoas com acesso físico ao dispositivo e operadores. Considera também falhas de rede, acessos simultâneos e alterações indevidas no código distribuído. A proteção local depende da integridade do navegador e do dispositivo.

## Riscos e verificações

| Risco | Controle esperado | Como verificar com dados fictícios |
|---|---|---|
| Acesso a outro perfil | Verificar identidade, provedor, validade da autorização e titularidade a cada leitura e gravação. Proibir listagens. | Emular duas contas e conferir recusas nas duas direções, após revogação e após expiração. |
| Exposição em dispositivo compartilhado | Usar sessão em memória, limpar o estado na troca de conta e interromper a leitura ao ocultar a aba. | Sair, trocar de conta e retornar após o prazo de inatividade. Verificar que o resumo anterior não reaparece. |
| Coleta indevida | Exigir ação e permissão para o sensor. Limitar as amostras em memória. Excluir localização, leituras brutas e consultas do conteúdo sincronizado. | Recusar a permissão, interromper a leitura e conferir o formato da sincronização e da exportação. |
| Perda ou alteração do resumo | Vincular a cifra à conta e à revisão, validar importações e rejeitar gravações desatualizadas. | Usar chave incorreta, arquivo alterado e sessões concorrentes. Confirmar que a cópia válida permanece íntegra. |
| Exclusão incompleta | Remover perfil e autorização em conjunto, concluir a remoção da identidade e revisar a retenção. | Testar exclusão após expiração e retomar uma exclusão interrompida. Confirmar que o acesso continua bloqueado. |
| Indisponibilidade | Agrupar gravações, validar limites no servidor e acompanhar o consumo agregado. | Simular falha de rede e limite de escrita. Conferir o aviso de sincronização interrompida e a possibilidade de exportar. |
| Distribuição indevida | Restringir entradas do pacote, separar os ambientes e verificar o manifesto e os cabeçalhos. | Conferir o pacote em ambiente isolado e exercitar o procedimento de restauração. |

## Critérios de revisão

Antes de ampliar o acesso, valide consentimento, expurgo, recuperação, privacidade e capacidade de operação. Reavalie o modelo ao alterar fontes de dados, provedores de identidade, permissões, formato do resumo, regras ou dependências de distribuição.

Uma falha de isolamento, perda de integridade ou presença de dados pessoais nos artefatos interrompe a promoção. Registre evidências detalhadas em ambiente restrito. Consulte os [testes do piloto](../../web/test/pilot/), o [contrato dos dados](README.md#modelo-de-dados-e-autorização) e o [guia de operação](operacao.md).
