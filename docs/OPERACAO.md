# Operação

> Documento vivo. Seções marcadas *(Fase 3)* serão completadas até 17/12/2026.

## Ambientes

| Ambiente | Worker | Banco (Neon `embrasca-financeiro`, `cool-rice-49901715`) | Deploy |
|---|---|---|---|
| Local | `vite dev` | Postgres local **ou** branch `testes` | — |
| Testes | `embrasca-financeiro-testes` (workers.dev) | branch `testes` | GitHub Actions › Deploy › *Run workflow* |
| Produção | `embrasca-financeiro` (`financeiro.embrasca.com.br`) | branch `producao` | automático após CI verde na `main`, com aprovação no environment `producao` |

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

**Cloudflare** (por ambiente):
```bash
bunx wrangler secret put DATABASE_URL --env producao
```
Repita para `SESSION_SECRET` (gere com `openssl rand -hex 32`), `ENTRA_TENANT_ID`, `ENTRA_CLIENT_ID`, `ENTRA_CLIENT_SECRET`, `ENTRA_REDIRECT_URI`, `GRAPH_SITE_ID`, `APP_URL` e, na Fase 3, `ALERT_TEAMS_WEBHOOK_URL` e `ALERT_MAIL_FROM`. Troque `--env producao` por `--env testes` para o ambiente de testes.

**GitHub** (Settings › Environments `testes` e `producao`): `DATABASE_URL_MIGRATIONS`, `CLOUDFLARE_API_TOKEN` (token com permissão só de *Workers Scripts: Edit*), `CLOUDFLARE_ACCOUNT_ID`. No environment `producao`, ative *Required reviewers*.

**`DEV_LOGIN` nunca** é definido em ambiente publicado; o build falha se existir.

## Deploy

1. Abra um PR para a `main`; o CI precisa passar (lint, tipos, testes, testes de banco, gitleaks, Semgrep).
2. Após o merge, o workflow **Deploy** aplica as migrations na branch `producao` e publica o Worker (com aprovação).
3. Testes: Actions › Deploy › *Run workflow* (`testes`).

## Proteções no Cloudflare

- DNS de `financeiro.embrasca.com.br` com proxy ativo; SSL *Full (strict)*; *Always Use HTTPS*; HSTS.
- WAF › Rate limiting: `/auth/*` até 20 requisições/min por IP; `/api/anexos` (POST) até 30/min por IP. O Worker tem limites próprios equivalentes (bindings `LIMITE_LOGIN` e `LIMITE_UPLOAD`).
- Opcional: Cloudflare Access na frente do domínio, exigindo a mesma identidade Microsoft.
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
| `SESSION_SECRET` | `wrangler secret put` | Encerra todas as sessões (todos entram de novo) |
| `ENTRA_CLIENT_SECRET` | novo segredo no Entra → `wrangler secret put` → apagar o antigo | Nenhum |
| Senha `app_runtime` | `ALTER ROLE` → `wrangler secret put DATABASE_URL` | Indisponibilidade de segundos |
| `CLOUDFLARE_API_TOKEN` | recriar no Cloudflare → GitHub | Nenhum |

Renovar o segredo do Entra antes do vencimento (anote a data aqui): **____/____/______**.

## Desenvolvimento local

```bash
bun install
```

```bash
cp .dev.vars.example .dev.vars
```

Preencha `.dev.vars`. Para usar o login de teste, defina `DEV_LOGIN=true` (só funciona com `APP_ENV=development`). Com Postgres local, aplique as migrations e defina a senha do `app_runtime`:

```bash
DATABASE_URL_MIGRATIONS=postgres://app_owner:...@127.0.0.1:5432/financeiro bun run migrar
```

```bash
bun run dev
```

## Backup e restauração *(Fase 3)*

## Incidentes *(Fase 3)*

Inclui a avaliação de comunicação à ANPD e aos titulares (LGPD, art. 48).
