# Desenvolvimento local do SAIFEN

Use a pasta do monorepo no Codex. A branch de trabalho é `develop`. A `main` guarda o código integrado. A branch `archive/firebase-20261226` preserva os fontes do piloto e seu [manifesto](../production/20261226.sha256). Conserve essa referência para comparação. A versão completa começa em `src/main.tsx` e `mobile/App.tsx`.

## Abrir e acompanhar

Na raiz, com as dependências existentes e Node 22.13+ da série 22 conforme o CI, confira a branch.

```bash
git status -sb
npm run dev:local
```

Abra [http://127.0.0.1:5174/](http://127.0.0.1:5174/) neste computador. A aba tem o prefixo **[DEV]**. Deixe o terminal aberto. O Vite atualiza a página ao salvar. Se já estiver rodando, reutilize essa aba. Para parar, use Ctrl+C no terminal do servidor ou peça ao Codex para encerrar o servidor local.

Os servidores conferem a branch ao iniciar. Para voltar ao trabalho depois de uma troca, pare os servidores e use `git switch develop` com a árvore limpa. Mudanças sem commit pertencem à pasta de trabalho e podem acompanhar uma troca de branch. Revise-as antes de trocar. Não descarte nem inclua mudanças de outras tarefas por acidente.

## Testar

| Comando na raiz | Uso |
|---|---|
| `npm run dev:check` | Valida imports e heatmap, roda os testes web e mobile, verifica TypeScript mobile e cria um build local em `build/saifen-development/`. |
| `npm run dev:ui` | Com a web local ligada, testa controles no Chromium, recompila o mapa embarcado e verifica a interface no WebKit e Chromium. Usa Playwright já instalado, com serviços externos simulados. |
| `npm run dev:iphone` | Inicia Metro na rede local pela porta 8083. Com o Mac e o iPhone na mesma rede Wi-Fi de confiança, abra o QR no Expo Go compatível com o SDK do projeto. Encerre com Ctrl+C. |

A interface nativa usa Fast Refresh. Para mudanças no mapa React embarcado ou em `shared/`, reinicie o Metro e recarregue o app. Os sensores físicos precisam de teste no aparelho. A coleta nativa em segundo plano exige build próprio. Use apenas dados de teste. Se faltar uma dependência ou for necessário mudar permissões de rede, configuração de segurança ou credenciais, peça aprovação antes.

### O que fica separado

- O Vite local escuta apenas em `127.0.0.1`, com porta e cache próprios. Não lê arquivos `.env` e não usa o Firebase do piloto. O mapa consome os artefatos do checkout. O comando do iPhone abre o Metro na rede somente quando solicitado.
- No modo **SAIFEN Dev** o Expo ignora o Supabase e o servidor remoto de dados. Usa as camadas embarcadas, identificadores e filas separados, inclusive para relatórios de teste, e guarda capturas em `behavior-dev/`. O app normal mantém seus nomes de armazenamento. Relatos locais ficam no aparelho e não acionam socorro.
- A navegação normal pode baixar o mapa de fundo do OpenStreetMap. Ao confirmar o cálculo de uma rota, os pontos são enviados ao serviço externo de rotas. Para testar use locais fictícios ou públicos. O ambiente local não é totalmente offline.
- Para tarefas específicas de contas, o [piloto emulado](../production/README.md#reproduzir-com-segurança) usa outra interface e outro projeto. Os comandos acima não iniciam o piloto, não fazem treino, não instalam dependências nem publicam.

## Da feature à publicação

1. Peça ao Codex para implementar a feature em `develop`. Acompanhe no endereço local, valide a interação e rode os testes pertinentes do [guia de qualidade](quality.md).
2. Revise `git status -sb` e `git diff`, inclusive os arquivos novos. Quando solicitado, faça commit convencional apenas dos arquivos e trechos da feature. Preserve mudanças de outras tarefas, inclusive nos lockfiles. Revise `git diff main...develop` para conferir o conjunto já commitado.
3. Antes do envio, confira a autoria, os dados incluídos, as integrações externas e os gatilhos do CI. Com autorização, envie somente `develop` ao GitHub. Para integrar, abra um PR de `develop` para `main`. Se houver outras features pendentes, monte o PR em uma branch de entrega baseada na `main` atual, com apenas os commits aprovados e suas dependências. Valide o conjunto novamente. Aguarde CI e revisão antes do merge autorizado.
4. Confirme separadamente o destino e a revisão a publicar. O merge não publica o app no Firebase. Mudanças de pipeline ou de dados na `main` podem regenerar o heatmap automaticamente. Migrações têm fluxo manual próprio. Para o piloto, siga o [guia de publicação e rollback](../production/operacao.md). O mapa completo e o Expo precisam de uma entrega específica. Nunca publique o build local no Hosting do piloto.
5. Após uma publicação autorizada, valide a URL ou o binário, confira as funções alteradas e mantenha a última versão estável para reversão. Atualize `develop` com a `main` integrada antes da próxima entrega.
