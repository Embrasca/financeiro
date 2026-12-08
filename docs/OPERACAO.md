# Operação

> Documento vivo. Seções marcadas *(Fase 3)* serão completadas até 17/12/2026.

## Ambientes

| Ambiente | Projeto na Vercel | Banco (Neon `embrasca-financeiro`, `cool-rice-49901715`) | Deploy |
|---|---|---|---|
| Local | `vite dev` | Postgres local **ou** branch `testes` | — |
| Testes | `embrasca-financeiro-testes` (endereço `*.vercel.app` ou `financeiro-testes.embrasca.com.br`) | branch `testes` | GitHub Actions › Deploy › *Run workflow* |
| Produção | `embrasca-financeiro` (`financeiro.embrasca.com.br`) | branch `producao` | automático após CI verde na `main`, com aprovação no environment `producao` |

São **dois projetos separados na Vercel** (cada um com as suas variáveis e o seu domínio), para que um segredo de testes nunca abra a produção.

## Papéis do banco (uma vez por branch)

As migrations criam `app_runtime` e `app_backup` **sem login**. Defina as senhas no editor SQL do Neon (como `app_owner`), gerando cada uma com `openssl rand -base64 32`:

```sql
ALTER ROLE app_runtime LOGIN PASSWORD '<senha forte>';
ALTER ROLE app_backup  LOGIN PASSWORD '<outra senha forte>';
```

Não crie esses papéis pelo console ou pela API do Neon: papéis criados assim entram no grupo `neon_superuser` e passariam a ignorar o RLS.

URLs (use o host **com `-pooler`**):
- `DATABASE_URL` = `postgres://app_runtime:...@<host-pooler>/financeiro?sslmode=require` (aplicação)
- `DATABASE_URL_MIGRATIONS` = `postgres://app_owner:...@<host>/financeiro?sslmode=require` (somente CI/local)
- `DATABASE_URL_BACKUP` = `postgres://app_backup:...@<host>/financeiro?sslmode=require` (somente backup, Fase 3)

## Segredos

Nunca em arquivo versionado nem em variável `VITE_*`.

**Vercel** (em cada projeto: *Settings › Environment Variables*, ambiente **Production**, marcando **Sensitive** nos segredos):

`APP_ENV=production`, `AMBIENTE` (`testes` ou `producao`), `APP_URL`, `DATABASE_URL`, `SESSION_SECRET` (gere com `openssl rand -hex 32`), `CRON_SECRET` (idem), `ENTRA_TENANT_ID`, `ENTRA_CLIENT_ID`, `ENTRA_CLIENT_SECRET`, `ENTRA_REDIRECT_URI`, `GRAPH_SITE_ID`, `GRAPH_LIBRARY` (só se a biblioteca não se chamar `Sistema Financeiro`) e, na Fase 3, `ALERT_TEAMS_WEBHOOK_URL` e `ALERT_MAIL_FROM`.

Nunca cadastre `DEV_LOGIN` nem `DATABASE_URL_MIGRATIONS` na Vercel.

**GitHub** (*Settings › Environments* `testes` e `producao`): `DATABASE_URL_MIGRATIONS`, `VERCEL_TOKEN` (criado em *Vercel › Account Settings › Tokens*, limitado ao time da Embrasca), `VERCEL_ORG_ID` e `VERCEL_PROJECT_ID` (do projeto daquele ambiente: *Project › Settings › General*). No environment `producao`, ative *Required reviewers*.

## Deploy

1. Abra um PR para a `main`; o CI precisa passar (lint, tipos, testes, testes de banco, gitleaks, Semgrep).
2. Após o merge, o workflow **Deploy** aplica as migrations na branch `producao`, gera o build com a CLI da Vercel e publica (com aprovação).
3. Testes: Actions › Deploy › *Run workflow* (`testes`).

O deploy automático por Git da Vercel fica **desligado** (`vercel.json`), para nada ir ao ar sem migrations, CI e aprovação. Não conecte o repositório para deploy automático.

## Proteções na Vercel

- **Domínio:** em *Project › Settings › Domains*, adicione `financeiro.embrasca.com.br`. A Vercel mostra o registro **CNAME** a criar no DNS atual do embrasca.com.br. Só esse registro é criado; o DNS do domínio continua onde está, e o e-mail do Microsoft 365 não é afetado. HTTPS e certificado são automáticos.
- **Firewall › Rules › rate limiting:** `/auth/*` até 20 requisições/min por IP; `/api/anexos` (POST) até 30/min por IP. O sistema também tem limites próprios equivalentes, guardados no banco (`limite_consumir`, migração 0006).
- **Firewall › Bot Protection** e **Attack Challenge Mode** (em caso de ataque) disponíveis no mesmo painel.
- **Deployment Protection:** mantenha *Standard Protection* (os endereços de deploy que não são o domínio principal ficam protegidos).
- **Cron Jobs** (*Project › Settings › Cron Jobs*): as três rotinas aparecem depois do primeiro deploy. Precisam do plano **Pro** (o Hobby só roda uma vez por dia). Sem `CRON_SECRET` cadastrado, a rota `/api/rotinas` recusa tudo.
- Monitor externo de disponibilidade em `https://financeiro.embrasca.com.br/api/saude` (200 = ok, 503 = banco ou SharePoint indisponível).

## Primeiro administrador (uma vez por ambiente)

Depois das migrations, crie quem vai cadastrar os demais usuários. Use o e-mail da sua conta Microsoft 365 da Embrasca:

```bash
DATABASE_URL_MIGRATIONS=postgres://app_owner:...@<host>/financeiro?sslmode=require bun run criar-administrador -- --email voce@embrasca.com.br --nome "Seu Nome" --perfis aprovador
```

`--perfis` é opcional (financeiro, aprovador, contador, ti; separados por vírgula). Entre no sistema com essa conta e cadastre as demais pessoas em *Administração › Usuários e perfis*. Rodar de novo com o mesmo e-mail reativa o cadastro e devolve o papel de administrador (útil se alguém ficar sem acesso).

## Bloquear um usuário (urgente)

1. Em *Administração › Usuários e perfis*, abra a pessoa e desmarque **Acesso ativo**. As sessões abertas são encerradas na hora e o login seguinte é recusado.
2. Se a conta Microsoft dela estiver comprometida, revogue também as sessões no Entra (*Usuários › pessoa › Revogar sessões*).
3. Sem acesso à tela (emergência), no editor SQL do Neon (`producao`, como `app_owner`):
   ```sql
   UPDATE usuarios SET ativo = false WHERE email = '<email>';
   SELECT encerrar_sessoes_usuario(id, 'bloqueio') FROM usuarios WHERE email = '<email>';
   ```
   As alterações ficam registradas na auditoria.

## Trocar segredos

| Segredo | Como trocar | Efeito |
|---|---|---|
| `SESSION_SECRET` | alterar na Vercel → novo deploy | Encerra todas as sessões (todos entram de novo) |
| `CRON_SECRET` | alterar na Vercel → novo deploy | Nenhum |
| `ENTRA_CLIENT_SECRET` | novo segredo no Entra → alterar na Vercel → novo deploy → apagar o antigo no Entra | Nenhum |
| Senha `app_runtime` | `ALTER ROLE` → alterar `DATABASE_URL` na Vercel → novo deploy | Indisponibilidade de segundos |
| `VERCEL_TOKEN` | recriar na Vercel → GitHub | Nenhum |

Variáveis alteradas na Vercel só valem a partir do **próximo deploy** (Actions › Deploy, ou *Redeploy* no painel).

Renovar o segredo do Entra antes do vencimento (anote a data aqui): **____/____/______**.

## Desenvolvimento local

```bash
bun install
```

```bash
cp .env.example .env.local
```

Preencha `.env.local`. Para usar o login de teste, defina `DEV_LOGIN=true` (só funciona com `APP_ENV=development`). Com Postgres local, aplique as migrations e defina a senha do `app_runtime`:

```bash
DATABASE_URL_MIGRATIONS=postgres://app_owner:...@127.0.0.1:5432/financeiro bun run migrar
```

```bash
bun run dev
```

## Backup e restauração *(Fase 3)*

## Incidentes *(Fase 3)*

Inclui a avaliação de comunicação à ANPD e aos titulares (LGPD, art. 48).
