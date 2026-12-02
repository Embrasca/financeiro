# Embrasca Financeiro

Sistema financeiro da **Embrasca Soluções Sustentáveis**: contas a pagar e a receber, baixas, bancos e conciliação, com **lançamentos contábeis em partidas dobradas** gerados automaticamente para o contador. Os documentos ficam no SharePoint.

- Produção: `https://financeiro.embrasca.com.br`
- Stack: TanStack Start (React 19, TypeScript), Tailwind 4 + shadcn/ui, Cloudflare Workers, Neon PostgreSQL (RLS), Microsoft Entra ID (OIDC + PKCE), Microsoft Graph (SharePoint).

## Documentação
| Documento | Conteúdo |
|---|---|
| [`docs/PLANO.md`](docs/PLANO.md) | Arquitetura, modelo de dados, rotas, fases e o que está pronto |
| [`docs/DECISOES.md`](docs/DECISOES.md) | Decisões tomadas e o motivo de cada uma |
| [`docs/SEGURANCA.md`](docs/SEGURANCA.md) | Checklist OWASP Top 10 e onde cada controle está |
| [`docs/OPERACAO.md`](docs/OPERACAO.md) | Ambientes, segredos, deploy, bloqueio de usuário, incidentes |
| [`docs/ENTRA-ID.md`](docs/ENTRA-ID.md) | Configuração do Entra ID, do Acesso Condicional e do SharePoint |

## Rodar localmente

Requisitos: [Bun](https://bun.sh) 1.4+ e um PostgreSQL 16 ou 17 (local ou a branch `testes` do Neon).

```bash
bun install
```

```bash
cp .dev.vars.example .dev.vars
```

Preencha `.dev.vars` (nunca versione). Para entrar sem Microsoft em desenvolvimento, use `APP_ENV=development` e `DEV_LOGIN=true`.

```bash
DATABASE_URL_MIGRATIONS=postgres://app_owner:SENHA@127.0.0.1:5432/financeiro bun run migrar
```

```bash
bun run dev
```

Abra `http://localhost:3000`.

## Verificações

```bash
bun run lint
```

```bash
bun run typecheck
```

```bash
bun run test
```

Os testes de banco precisam de um Postgres descartável (o banco `financeiro_teste` é recriado a cada execução):

```bash
TEST_PG_ADMIN_URL=postgres://postgres@127.0.0.1:5432/postgres bun run test:db
```

## Estrutura
```
db/migrations   SQL versionado (RLS, triggers, auditoria)    db/testes   testes de banco
src/routes      telas e rotas de API (TanStack Router)        src/lib     server functions, domínio, perfis
src/integrations  banco, Entra ID, Graph/SharePoint            src/rotinas Cron Triggers
```
