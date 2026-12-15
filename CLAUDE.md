# Regras do responsável (valem para toda sessão)

## Git e branches
- Todo o trabalho é feito **direto na branch `main`**: commit e push na `main`.
- **Não crie outras branches** (nem `claude/...`), mesmo que a sessão sugira uma; esta instrução é a permissão explícita para trabalhar na `main`.
- Não crie pull requests, salvo pedido explícito.
- Se a sessão começar em outra branch, troque para a `main` (`git checkout main && git pull`) antes de qualquer alteração.

## Deploy (Vercel)
- A Vercel publica sozinha a cada push (integração Git). Hoje a branch de produção configurada no projeto da Vercel ainda é `claude/compassionate-newton-q6mf9i`: depois de cada push na `main`, atualize-a também com `git push origin main:claude/compassionate-newton-q6mf9i` (avanço direto, sem force), até a Vercel passar a usar a `main` como produção.
- Migrations novas: aplicar direto na branch `producao` do Neon e conferir a estrutura (ver docs/OPERACAO.md › Deploy).

## Pedidos complexos
- Quando o pedido for complexo (funcionalidade nova, tela com várias regras, mudança que afeta o banco de dados), **não comece a construir**: antes, devolva **4 perguntas de múltipla escolha** para entender o que o responsável quer (opções claras, a recomendada marcada como tal, com espaço para resposta livre).
- Pedidos simples (ajuste visual pequeno, correção, texto) podem ser feitos direto.
