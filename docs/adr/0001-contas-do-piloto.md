# ADR 0001 · Contas e sincronização no piloto do SAIFEN

**Estado** — adotada para o piloto técnico. A abertura ao público depende de validação operacional.

## Contexto

O lançamento deve sincronizar o perfil de movimento e preferências entre aparelhos, com cadastro ou entrada por e-mail, Google e Apple. Há um teto de zero reais, sem billing, trials, créditos ou cartões. A identidade precisa ser validada pelo serviço. Um ID local, o identificador de relatos e uma chave pública de projeto não comprovam propriedade de um perfil.

## Escolha

Manter React, Vite, os componentes de dados e o cálculo de histogramas do Expo. Separar um pacote web para Safari e desktop. Adotar Authentication padrão, Firestore Standard e Hosting clássico no **Firebase Spark** como uma unidade substituível. Validar primeiro com os emuladores oficiais sem conta. O aplicativo não recebe credenciais administrativas. O primeiro login social cria a conta. Exigir e-mail verificado e autorização individual com prazo antes de ler ou escrever um resumo. Apple real depende do programa e configuração próprios da Apple. O botão permanece indisponível na distribuição externa até validação. Separe as contas administrativas das identidades de teste.

## Alternativas e efeitos

- Supabase já existe como opção para relatos e PostGIS. Seu SMTP padrão não serve cadastro por senha de público externo. Exigiria um serviço de envio adicional e confirmação de termos e disponibilidade sem custos. Preservar a instalação existente, sem compartilhar as permissões das RPCs.
- Workers e D1 resolvem armazenamento, mas ainda exigiriam identidade e envio de verificações, ou nova implementação de credenciais. O protótipo de convite como única credencial foi descartado ao confirmar os provedores desejados.
- Uma página sem backend não sincronizaria os aparelhos. O cliente isolado reduz exposição, mas não entrega ainda login no binário Expo, mapa de ruas, navegação, gravação de fundo, despacho ou relatos. Adotar uma interface adicional só enquanto o cliente completo depender de serviços não liberados.
- O Spark pode interromper serviços. Não usar essa infraestrutura para operações críticas. A contratação fica condicionada à checagem do [custo e termos](../production/custos.md), das [regras de dados](0002-resumo.md) e do [procedimento](../production/README.md). Revisar se exigir múltiplos dispositivos concorrentes com edição contínua, automação de expurgo ou restrição anterior ao cadastro.
