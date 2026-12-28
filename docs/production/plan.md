# Plano do piloto web

O piloto combina consulta preventiva de pontos de apoio em São Paulo com sincronização opcional do perfil de movimento e das preferências entre aparelhos. O acesso ao perfil exige identidade verificada e convite válido. O usuário decide quando iniciar a leitura dos sensores.

## Fronteiras entre os clientes

- O mapa completo e o Expo usam entradas próprias. O piloto tem uma distribuição separada em `src/pilot/`. O treinamento dos modelos permanece na CLI.
- O pacote do piloto inclui somente as bases municipais revisadas de distritos e pontos de apoio. Deixe microdados, ocorrências, rotas e integrações de relatos fora do pacote.
- O resumo sincronizado contém preferências e histogramas cifrados. Mantenha no aparelho as amostras e os identificadores locais. Não associe capturas anteriores ou relatos a uma conta por inferência.
- O piloto não presta atendimento de emergência. Em falhas de rede ou permissão, informe quando a sincronização estiver interrompida.

## Critérios de entrega

1. Confira o [orçamento](custos.md), a licença das fontes, o consentimento, a retenção e as condições de exclusão antes de admitir participantes.
2. Teste com os emuladores e dados sintéticos. Verifique login, isolamento entre contas, conflitos entre aparelhos, expiração, revogação, exportação e exclusão. Consulte as decisões sobre [identidade](../adr/0001-contas-do-piloto.md) e [resumo cifrado](../adr/0002-resumo.md).
3. Revise o conteúdo do pacote e os limites de acesso. Compare o manifesto, teste a recuperação em diretório vazio e registre as evidências técnicas em armazenamento privado.
4. A publicação exige autorização específica para o destino e a revisão. Siga o [procedimento de entrega e recuperação](operacao.md). O CI de testes não publica o piloto.
