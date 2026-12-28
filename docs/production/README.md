# SAIFEN · Piloto de contas e movimento

O piloto web oferece consulta pública a pontos de apoio e sincronização opcional por convite. O acesso à conta usa e-mail ou Google. Faça os testes com identidades fictícias e confira os [critérios de entrega](operacao.md) antes de admitir participantes.

A estimativa de infraestrutura recorrente é **R$ 0** para 25 convidados no Spark sem faturamento. A adesão paga comum à Apple não cabe nesse orçamento. A Apple permanece desativada por custo e é simulada exclusivamente nos testes locais. [Orçamento e fontes](custos.md) · [Plano inicial](plan.md) · [Identidade](../adr/0001-contas-do-piloto.md) · [Resumo cifrado](../adr/0002-resumo.md) · [Ameaças](teste-saif-threat-model.md)

## O que está separado

| Ambiente | Quem e para quê | Dados e efeito |
|---|---|---|
| Desenvolvimento existente | Equipe com React, HTML/JS ou Expo | Mantém mapa completo, sensores, CLI de treino e integrações opcionais. Não distribuir seu `dist/` como piloto. |
| Teste isolado | Identidades fictícias em `demo-saifen`, loopback | Auth e Firestore emulados. Eventos artificiais no teste de navegador. Encerrar descarta a base temporária. |
| Piloto remoto · validação técnica | Até 25 convidados, sessão individual, web móvel e desktop | Dados reais só após liberação. A consulta de equipamentos é pública. Ter uma conta não dá direito ao perfil sincronizado sem convite. |
| Produção | Depende dos [critérios de entrega](operacao.md) | Sem lançamento nesta etapa. Login nativo Expo, uso em segundo plano e distribuição em lojas não estão incluídos no pacote web. |

### Situação de partida

```mermaid
flowchart LR
  subgraph Local
    SSP[Planilhas SSP] --> CLI[Python CLI KDE]
    CLI --> Dados[shared heatmaps]
    Expo[Expo] --> Mem[SecureStore e fila local]
    Dados --> Expo
    Dados --> Web[React e HTML]
  end
  Web --> Tiles[OSM e OSRM]
  Expo --> Web
  Expo -. GPS e relato se configurado .-> PG[Supabase PostGIS]
```

A fila em `mobile/src/services/crimes.ts` e o monitor em `mobile/App.tsx` ficam no cliente preexistente. Não apontar o piloto para esse banco, não atribuir relatos antigos a um UID e não migrar a memória do iPhone sem escolha explícita. A interface existente inclui rotas externas. O [roteador da FOSSGIS](https://routing.openstreetmap.de/about.html) processa e registra a consulta. O [serviço de tiles](https://operations.osmfoundation.org/policies/tiles/) recebe a área consultada e não garante disponibilidade.

### Arquitetura do piloto web

```mermaid
flowchart LR
  subgraph Construcao
    G[GeoSampa revisado] --> B[Vite e React]
    M[Funções de movimento do Expo] --> B
  end
  subgraph Aparelho
    UI[SAIFEN web] --> Mapa[Mapa vetorial e busca local]
    Sensor[Movimento autorizado] --> H[Histogramas em RAM]
    H --> C[Web Crypto]
    UI --> C
    C --> Arq[Cópia cifrada opcional]
  end
  subgraph Firebase_Spark
    Host[Hosting global]
    Auth[Authentication EUA]
    R[Firestore Rules]
    DB[Firestore Standard em São Paulo]
    R --> DB
  end
  B -. promoção manual .-> Host
  Host -->|HTTPS| UI
  UI -->|HTTPS SDK| Auth
  Auth -->|token| UI
  Auth --> OAuth[Google]
  C -->|HTTPS com token e revisão| R
  Admin[Operador do piloto] -. convites e expurgo .-> DB
```

Nenhum worker, servidor próprio, treinamento no aplicativo, SMS, Analytics, Functions ou Storage. Só entram duas bases municipais revisadas com hash em `tools/pilot/build.mjs`. São 96 distritos, 93 equipamentos da Polícia Civil e 52 unidades de urgência. Os limites simplificados e agrupamentos têm atribuição na tela. A adaptação dos dados segue a [licença GeoSampa](https://prefeitura.sp.gov.br/web/licenciamento/w/licen%C3%A7a-para-uso-de-dados-do-geosampa) e [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/deed.pt-br). Ao atualizar, revisar origem, licença, atributos, cobertura, data e integridade antes de mudar os hashes.

O pacote não publica BOs, coordenadas amostradas pelo KDE, trajetos ou dados de fluxo. Antes de reintroduzir a camada de criminalidade, confirmar redistribuição, gerar agregados na CLI, suprimir grupos pequenos e revisar inferências entre filtros. As amostras de `pipeline/saifen_pipeline/kde.py` mantêm posições reais. O diretório de apoio não comprova atendimento nem abertura. O movimento não identifica roubos nem dispara socorro.

## Reproduzir com segurança

Na raiz, a instalação habitual permanece como está. Para um checkout limpo, preparar os clientes com `npm ci` e `npm --prefix mobile ci` usando Node 22. Para a etapa isolada, usar Node 26, Java 25, Firebase CLI 16.0.1 e Python com Playwright 1.60.0. As ferramentas podem ficar em pasta temporária. O SDK do piloto tem manifesto próprio e não altera o lockfile da raiz.

```bash
npm install --prefix src/pilot --no-package-lock --ignore-scripts --no-audit --no-fund
tools_dir="$(mktemp -d)"
npm install --prefix "$tools_dir" --ignore-scripts --no-package-lock --no-audit --no-fund firebase-tools@16.0.1
export PATH="$tools_dir/node_modules/.bin:$PATH"
export FIREBASE_EMULATORS_PATH="$tools_dir/emulators"
python3 -m venv "$tools_dir/check"
source "$tools_dir/check/bin/activate"
python -m pip install playwright==1.60.0
python -m playwright install chromium webkit
npm test
npm --prefix mobile test
npm run pilot:check
```

O executor usa `.venv/bin/python` do projeto se já presente. Nesse caso, Playwright deve estar disponível nesse ambiente. Para certificados do sistema em macOS, é possível usar `NODE_USE_SYSTEM_CA=1`. Não desligar a validação TLS. As dependências diretas do piloto estão fixadas, mas a resolução transitiva pode mudar sem um lock próprio. Reter o pacote aprovado, validar a árvore e resolver esse ponto antes da distribuição remota.

Para navegar, rodar **`npm run pilot`** e abrir [a interface local](http://127.0.0.1:18421/). O processo reserva apenas loopback, nas portas 18421, 19099 e 18080, e encerra com Ctrl+C. A primeira execução pode baixar o emulador. Nunca expor os emuladores à LAN, a túneis ou ao iPhone físico. O simulador de Auth não protege identidades reais. [Funcionamento do emulador](https://firebase.google.com/docs/emulator-suite/connect_auth)

1. Abrir **Perfil**. Escolher **Criar conta** com um endereço fictício que termine em `@example.invalid` e senha descartável de pelo menos 12 caracteres. Nos popups emulados de Google e Apple, criar uma identidade fictícia com esse mesmo sufixo.
2. Em outro terminal, rodar `node tools/pilot/invite-local.mjs` e informar o e-mail fictício. O utilitário atua só no projeto demo em loopback e consome a confirmação local de e-mail se necessária. Voltar à interface e tocar em **Já confirmei** ou **Verificar convite**. A validade de teste é de duas horas.
3. Guardar a chave fora da aplicação e ativar a sincronização. A chave não é a senha. Para abrir em outra sessão, entrar na mesma conta, informar a chave e aceitar a sincronização. Perder a chave impede recuperar o conteúdo, inclusive após redefinir a senha.
4. Ajustar o filtro em Apoio e o texto em Perfil. Para o sensor, tocar em **Iniciar leitura** e conceder a permissão do navegador. Sem sinal suficiente, a captura para. O navegador do computador pode não ter sensor. Esconder a aba ou sair do painel interrompe a leitura. A sincronização das alterações confirmadas é automática. Fechar a aba antes da confirmação pode perder a atualização em memória.

## Modelo de dados e autorização

| Recurso | Conteúdo e permissão | Limite e ciclo de vida |
|---|---|---|
| Authentication | UID, e-mail, informações recebidas do provedor. Cadastro por senha ou primeiro acesso social. Usar contas verificadas. | Sessão do app em memória, saída após 15 minutos de aba oculta, sujeita à suspensão do navegador. Sem vinculação manual por coincidência de e-mail. |
| `members/{uid}` | Operador grava `enabled` booleano e `until` timestamp. O cliente não lê nem concede acesso. | Expiração em até 30 dias. Concessões superiores a 30 dias de prazo restante são recusadas. Gerenciar no máximo 25 convites no piloto. |
| `profiles/{uid}` | Um documento com `cipher`, `revision`, `updated`, `day`, `writes`. Só GET individual do titular verificado com provedor permitido e convite válido. | Um commit por minuto, 60/dia UTC por titular, revisão estritamente crescente, timestamp do servidor, sem consultas por coleção. |
| Memória local | Até 200 leituras momentâneas. Soma de até 240 observações por contexto antes de reduzir os histogramas. | Nenhum evento bruto persistido. Não há coordenadas, cursor de gravação, pesquisas, trajetos ou sessão do Expo no resumo. |
| Arquivo do titular | JSON com revisão e conteúdo cifrado. Sem chave embutida. | Até 512 bytes na importação. Conservação e remoção pelo titular. |

No pacote remoto, a configuração com Apple ligada interrompe o build. A interface publica apenas os provedores habilitados. As regras aceitam exclusivamente `password` e `google.com`. O emulador pode exercitar a interface de login Apple, sem acesso aos perfis com esse provedor.

O Firebase Auth autentica. As [regras](../../tools/pilot/firestore.rules) autorizam cada operação com UID do token, e-mail verificado e provedor. O projeto e a chave pública de configuração não são credenciais administrativas. O cliente cifra 203 bytes antes da transmissão. São versão, categoria de apoio, tamanho de texto e 200 contadores. AES-GCM usa chave aleatória de 256 bits, IV aleatório de 12 bytes por operação e UID e revisão como dados autenticados. Com a etiqueta de autenticação, resultam 231 bytes ou 308 caracteres Base64. As regras validam forma e metadados. A validação dos valores acontece no cliente, pois o banco não decifra o resumo.

O cliente envia mudanças em lote, verifica a versão remota a cada dois minutos enquanto visível e permite atualização manual. Em conflito, erro de permissão ou indisponibilidade, o sensor pausa e a cópia em memória pode ser exportada. Recarregar a versão da conta exige confirmação se houver edição. Não somar histogramas concorrentes, o que duplicaria observações. Sem acesso, manter a consulta pública já carregada. Sem rede no primeiro acesso, pode não haver página. O app não promete sincronização instantânea, funcionamento offline completo ou proteção física.

## Exclusão e privacidade

**Excluir conta** remove perfil e autorização em um lote, inclusive após expiração, antes de solicitar exclusão em Auth. Se o login precisar ser renovado, concluir a operação após nova entrada. O banco e o cadastro são serviços distintos. A remoção de uma conta diretamente pelo provedor pode deixar registros órfãos. Para revogar um aparelho perdido, revogar primeiro o convite, invalidar sessões e conferir a remoção dos acessos. Não há revogação seletiva por aparelho nesta fase.

Planejar revisão diária pelo responsável do piloto. Remover do banco registros expirados ou órfãos em até 24 h e apagar contas de teste ou não admitidas em até 7 dias. Suspender novos convites se houver atraso. Designe um responsável por estes procedimentos antes de admitir participantes. O acesso expira nas Rules ainda que o expurgo falhe. Backups manuais do usuário, sistemas do provedor, logs operacionais e retenção do dispositivo seguem políticas distintas. Não prometer eliminação imediata de todas as cópias. [Privacidade do Firebase](https://firebase.google.com/support/privacy) · [Gestão de usuários](https://firebase.google.com/docs/auth/web/manage-users)

O perfil é opcional. Não usar movimento como fator de autenticação. Validar base legal, informações de consentimento e revogação, transferência para fora do Brasil, subprocessadores e canal de atendimento antes de usar dados reais. O uso de Firestore em São Paulo não mantém Auth e infraestrutura global no Brasil. [Orientação da ANPD](https://www.gov.br/anpd/pt-br/assuntos/assuntos-internacionais/transferencia-internacional-de-dados)

Consulte o [procedimento de entrega, medição e recuperação](operacao.md).
