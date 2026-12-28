# ADR 0002 · Um resumo cifrado por pessoa

**Estado** — adotada no piloto. Consulte os [critérios de validação com perfis sintéticos](../production/operacao.md).

## Contexto

Movimento pode revelar hábitos. Uma conta não autoriza reaproveitar capturas da instalação anterior. O app precisa diferenciar uma sincronização concluída de perda de acesso, falta de rede e duas gravações simultâneas.

## Escolha

Guardar somente uma versão do resumo por UID. Não transferir o cursor do gravador, nomes, locais, sessões, amostras ou modelos. O navegador valida e codifica os dois conjuntos de histogramas e preferências num formato de tamanho fixo. Cifra localmente via Web Crypto com chave aleatória separada da senha, IV novo e autenticação vinculada ao UID e revisão. Entregar a chave à pessoa, que a usa também para abrir o resumo no outro aparelho. Sessão e chave em memória, logout as descarta. Não enviar a chave ao Firestore.

Aplicar as regras no provedor. Uma autorização temporária emitida pelo operador é obrigatória. Impedir consultas por coleção, alterações de dono e atualizações sobre versão antiga. Diante de conflito, parar o envio, permitir exportar o estado local e exigir ação explícita para recarregar. A autorização veda uso depois do vencimento, a remoção física é operação distinta.

## Consequências

O operador não recupera a chave nem pode validar o conteúdo cifrado do cliente. A perda da chave exige reiniciar o resumo. O acesso autenticado pode apagar sua própria cópia, inclusive sem a chave. Código malicioso no navegador ou acesso ao aparelho desbloqueado seguem como riscos. Ver [modelo de ameaças](../production/teste-saif-threat-model.md). Não confiar em dados de movimento como identidade, alerta ou diagnóstico.
