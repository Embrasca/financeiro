# Sistema Financeiro Embrasca — Plano de implementação

> Situação: plano aprovado em 02/12/2026 · Fase 1 concluída · **etapa "Definições, infraestrutura e fundação" revisada em 08/12/2026** (ver §0) · Fase 2 em andamento (lançamentos e partidas prontos).
> Prazo final: **17/12/2026**. Atualizado em: 08/12/2026.

Legenda de status: ⬜ a fazer · 🟨 em andamento · ✅ pronto · ⏸️ adiado (com aviso)

---

## 0. Definições, infraestrutura e fundação — lista de verificação (08/12/2026)

| Item | Status | Observação |
|---|---|---|
| Pedir ao contador o plano de contas, o layout de importação, o regime tributário e as retenções | ⬜ pendente (responsável) | Até chegar, o sistema funciona com plano e layout de exemplo; retenções IRRF/ISS/INSS/PIS/COFINS/CSLL já cadastradas sem conta. |
| Definir perfis, valor-limite de aprovação e categorias com o gestor | 🟨 perfis ✅; limite e categorias pendentes (responsável) | Perfis: Financeiro, Aprovador, Contador, TI + Administrador de acessos (D36). Limite provisório R$ 10.000,00 (`aprovacao.limite_valor`). |
| Confirmar o plano do Microsoft 365 e as licenças | ✖ removido | Não é mais necessário: sem Acesso Condicional (D38). |
| Escolher a hospedagem e criar o repositório Git | ✅ | Vercel (D37); repositório `embrasca/financeiro`. Pendente: criar a branch `main` e protegê-la (revisão R4). |
| Criar o projeto no Neon com bancos de teste e de produção | ✅ | `embrasca-financeiro`, branches `producao` e `testes` (D23). Os dois bancos ainda estão vazios: as migrations 0001–0008 entram pelo workflow *Deploy* (`testes` manual; `producao` após merge na `main`), que precisa do segredo `DATABASE_URL_MIGRATIONS` nos environments do GitHub. |
| Configurar subdomínio, DNS, Cloudflare e HTTPS | ✅ (Cloudflare substituído) | Vercel + CNAME `financeiro.embrasca.com.br`, HTTPS automático (feito pelo responsável). Cloudflare deixou de ser usado (D37). |
| Ativar segundo fator e DNSSEC no Registro.br | ⬜ pendente (responsável) | Proteção da conta do domínio; independe do sistema. |
| Registrar o aplicativo no Entra ID (endereço de retorno, grupos, Sites.Selected) | ⬜ pendente (responsável) | Refazer no modelo simplificado: sem grupos e sem funções (`docs/ENTRA-ID.md` §1–3 e §5.2). |
| Ativar o segundo fator obrigatório e criar a conta de emergência | ✖ removido | Decisão do responsável (D38). |
| Criar o site Financeiro no SharePoint (biblioteca, colunas, permissões) | 🟨 site ✅; biblioteca pendente (responsável) | Site FINANCEIRO existe. Criar a biblioteca `Sistema Financeiro`, colunas e permissões (`docs/ENTRA-ID.md` §5.1; D39). |
| Criar o modelo de dados (débito = crédito, períodos, sem exclusão, RLS) | ✅ | Migrations 0001–0008; balanceamento, estorno e imutabilidade na 0007 (D40). 47 testes de banco. |
| Implementar o login com MSAL, a sessão e os perfis por grupo | ✅ (modelo atualizado) | OIDC + PKCE no servidor (`arctic` + `jose`, equivalente ao MSAL para aplicação web com servidor); perfis pelo cadastro no sistema, não por grupo (D36). |
| Implementar a trilha de auditoria | ✅ | Triggers de auditoria imutável + telas *Acessos* e *Auditoria* + alerta de perfis (D41). |
| Fazer a revisão de código da semana (OWASP Top 10) | ✅ | `docs/SEGURANCA.md` › Revisões de código semanais › 08/12/2026. |

## 1. Arquitetura

```
Navegador ──HTTPS──► financeiro.embrasca.com.br (Vercel: Firewall, rate limiting)
                         │
                         ▼
             Função Node 22 na Vercel (TanStack Start + Nitro, SSR + server functions)
               src/server.ts  ── cabeçalhos de segurança, CSRF (Origin), erro com a marca,
               │                 rota /api/rotinas (Vercel Cron)
               ├─ Middleware de sessão  → cookie __Host-sessao → tabela `sessoes`
               ├─ Middleware de perfil  → exige perfil por ação (financeiro/aprovador/contador/ti)
               ├─ Conexão por requisição (Pool WebSocket @neondatabase/serverless)
               │     BEGIN; set_config('app.user_id'|'app.perfis'|'app.ip'|'app.user_agent', …, true)
               │     → RLS + triggers no Postgres; COMMIT; pool.end() via ctx.waitUntil
               ├─ Microsoft Entra ID (OIDC, code + PKCE via `arctic`; ID token validado com `jose`)
               └─ Microsoft Graph (token app-only, Sites.Selected) → SharePoint "Financeiro"

Neon PostgreSQL: branches `testes` e `producao`
   papéis: app_owner (migrations) · app_runtime (aplicação, sem BYPASSRLS, sem DELETE)
           app_backup (somente leitura + BYPASSRLS, só para pg_dump no GitHub Actions)

Vercel Cron: */15 caixa de entrada · */5 avaliação de alertas · seg 08:00 BRT resumo semanal
GitHub Actions: CI (lint, typecheck, vitest, testes de banco, playwright, gitleaks, semgrep, npm audit)
                backup diário 03:00 BRT · teste de restauração mensal · deploy (main → producao)
```

**Princípios**
- A regra contábil vive em **funções puras TypeScript** (`src/lib/dominio/`) testadas com Vitest; o **banco garante** os invariantes (débito = crédito, conta analítica/ativa, período fechado, sem DELETE, auditoria).
- Dinheiro: `numeric(14,2)` no banco; no TypeScript, **centavos inteiros** (`number` inteiro) — nunca float para somar. Conversão só na borda (`dinheiro.ts`).
- Navegador nunca recebe segredo, item id do Graph nem link do SharePoint.
- Cada ação mutável: server function → middleware (sessão + perfil + Origin) → zod → transação com contexto RLS.

## 2. Stack (igual à referência, sem Supabase/Lovable)

| Camada | Escolha |
|---|---|
| Framework | TanStack Start + Router (rotas por arquivo, grupo `_authenticated`), React 19, TS estrito |
| Dados no cliente | TanStack Query |
| Formulários | react-hook-form + zod + @hookform/resolvers |
| UI | Tailwind 4, shadcn/ui (Radix) — só os componentes usados, lucide-react, sonner, recharts, date-fns |
| Build | Vite explícito: `tanstackStart`, `viteReact`, `tailwindcss`, `tsConfigPaths`, `nitro` (preset Vercel) |
| Deploy | Vercel (dois projetos: testes e produção), CLI da Vercel no GitHub Actions, `vercel.json` |
| Banco | Neon PostgreSQL, `@neondatabase/serverless` (Pool WebSocket por requisição) |
| Migrations | SQL puro em `db/migrations/NNNN_nome.sql` + runner próprio (`scripts/migrar.ts`, tabela `_migracoes` com checksum) usando `pg` (só dev/CI) |
| Auth | `arctic` (provedor MicrosoftEntraId, PKCE) + `jose` (JWKS, iss/aud/exp/nbf/nonce) |
| XML NF-e | `fast-xml-parser` |
| PDF (fase 3) | a confirmar — ver pergunta 6 |
| Testes | Vitest, `pg` contra Postgres (local no CI e branch `testes` do Neon), Playwright |
| Gerenciador | **bun** (como a referência, com `minimumReleaseAge` de 7 dias) — ver pergunta 5 |

Fontes **Sora** e **Manrope** servidas do próprio domínio (`public/fonts`, licença OFL), para a CSP poder ser `font-src 'self'`.

## 3. Estrutura de pastas

```
.
├─ .github/
│  ├─ workflows/ ci.yml · deploy.yml · backup.yml · restauracao.yml
│  └─ dependabot.yml
├─ db/
│  ├─ migrations/            0001_papeis_e_funcoes.sql, 0002_usuarios_sessoes_auditoria.sql, …
│  ├─ seed/testes.sql        dados de exemplo (só branch testes)
│  └─ testes/                testes de banco (RLS, sem DELETE, auditoria, período fechado)
├─ docs/ PLANO.md · DECISOES.md · SEGURANCA.md · OPERACAO.md · ENTRA-ID.md (passo a passo do registro)
├─ e2e/                      Playwright
├─ public/ fonts/ · favicon.ico · robots.txt
├─ referencia/event-sustain-hub/   (somente leitura; fora do lint/typecheck/semgrep)
├─ scripts/ migrar.ts · verificar-build.ts (falha se DEV_LOGIN) · backup/ (pg_dump+age+graph)
├─ src/
│  ├─ components/ui/         shadcn (copiados da referência, só os usados)
│  ├─ components/            app-shell, seletor-competencia, notifications-bell, kpi-card, field,
│  │                         kpi-tile, data-table (filtros/busca/paginação), dinheiro, estados
│  │                         (carregando/vazio/erro), file-uploader, anexos-lista
│  ├─ integrations/
│  │  ├─ entra/              oidc.server.ts (arctic + jose), grupos.ts
│  │  ├─ graph/              token.server.ts, sharepoint.server.ts (pastas, upload, download, metadados)
│  │  └─ db/                 pool.server.ts, transacao.server.ts (contexto RLS)
│  ├─ lib/
│  │  ├─ dominio/            regras puras: dinheiro, cpf-cnpj, partidas (motor), aprovacao,
│  │  │                      nome-arquivo, ofx, extrato-csv, nfe-xml, magic-bytes, competencia, conciliacao
│  │  ├─ server/             sessao.server.ts, middleware.server.ts (exigirSessao/exigirPerfil),
│  │  │                      auditoria.server.ts, alertas.server.ts, rate-limit.server.ts, log.server.ts
│  │  ├─ *.functions.ts      createServerFn por área: cadastros, titulos, aprovacoes, baixas,
│  │  │                      lancamentos, bancos, caixa-entrada, periodos, exportacoes, relatorios,
│  │  │                      auditoria, alertas, admin, painel, sessao
│  │  ├─ auth-context.tsx    usuário/perfis vindos do servidor (sem token no cliente)
│  │  ├─ competencia-context.tsx
│  │  ├─ error-capture.ts · error-page.ts (com a marca Embrasca) · utils.ts · formatos.ts
│  ├─ rotinas/               caixa-entrada.ts, alertas.ts, resumo-semanal.ts (Cron)
│  ├─ routes/                (ver seção 5)
│  ├─ server.ts · start.ts · router.tsx · styles.css
├─ .env.example · .gitignore · vercel.json · vite.config.ts · tsconfig.json
└─ README.md
```

## 4. Modelo de dados

Convenções: `id uuid default gen_random_uuid()`, `criado_em/atualizado_em timestamptz`, `criado_por/atualizado_por uuid → usuarios` (preenchidos por trigger a partir de `app.user_id`), dinheiro `numeric(14,2)`, competência `date` (sempre dia 1 do mês, com CHECK), enums Postgres em português.

### 4.1 Papéis e funções auxiliares (migration 0001)
- `app_owner` (dono), `app_runtime` (NOBYPASSRLS), `app_backup` (SELECT + BYPASSRLS, sem escrita).
- `usuario_atual() → uuid` (`current_setting('app.user_id', true)`), `perfis_atuais() → text[]`, `tem_perfil(p text) → bool`, `tem_algum_perfil(text[]) → bool`, `eh_sistema() → bool` (perfil `sistema`, usado só pelas rotinas Cron).
- `periodo_aberto(competencia date) → bool`.
- Trigger genérico `carimbar()` (criado/atualizado por/em) e `auditar()` (SECURITY DEFINER, grava antes/depois em JSONB, IP e user-agent de `app.ip`/`app.user_agent`).
- Trigger genérico `proibir_exclusao()` em tabelas financeiras (além de não haver GRANT DELETE).

### 4.2 Tabelas

| Tabela | Campos principais | Observações / garantias |
|---|---|---|
| `usuarios` | email (único), oid_entra (vinculado no 1º login), nome, perfis `perfil[]`, administrador, ativo, ultimo_login_em | cadastrada pelo administrador de acessos (D36); sem cadastro não há login |
| `sessoes` | id_hash (SHA-256 do ID do cookie), usuario_id, criada_em, ultimo_uso_em, expira_absoluta_em, ip, user_agent, encerrada_em | acesso só por funções SECURITY DEFINER (`sessao_criar/validar/encerrar`); cookie guarda o ID bruto, banco só o hash |
| `auditoria` | acao, entidade, entidade_id, antes, depois, usuario_id, ip, user_agent, criado_em | runtime: só INSERT/SELECT; trigger impede UPDATE/DELETE até pelo dono |
| `configuracoes` | chave, valor jsonb | limite de aprovação, N dias parceiro novo, N dias dados bancários, horário comercial, contas padrão (clientes, fornecedores, juros, multa, descontos, tarifas, rendimentos, impostos a recolher) |
| `contas_contabeis` | codigo_reduzido, classificacao, descricao, natureza D/C, tipo analitica/sintetica, conta_pai_id, ativa | únicos: código e classificação |
| `centros_custo` | codigo, nome, responsavel, ativo | |
| `categorias` | nome, tipo (receita/despesa/imposto/transferencia/investimento), conta_contabil_id **NOT NULL**, centro_custo_padrao_id, exige_documento_fiscal, ativa | FK + trigger: conta precisa ser analítica e ativa |
| `tipos_retencao` | codigo (IRRF, ISS, INSS, PIS, COFINS, CSLL), conta_a_recolher_id, conta_a_recuperar_id | |
| `parceiros` | tipo_pessoa, cpf_cnpj (único, CHECK de dígitos via função), razao_social, nome_fantasia, papel (cliente/fornecedor/ambos), banco, agencia, conta, pix_tipo, pix_chave, retencoes `text[]`, conta_contabil_id, ativo, cadastrado_em | |
| `parceiros_historico_bancario` | parceiro_id, antes, depois, alterado_por, alterado_em, confirmado_por, confirmado_em | gerado por trigger quando muda banco/agência/conta/PIX |
| `contas_bancarias` | banco, agencia, conta, tipo (corrente/aplicacao/caixa), conta_contabil_id, saldo_inicial, data_corte, ativa | |
| `periodos` | competencia (única), situacao (aberto/em_fechamento/fechado), fechado_por, fechado_em, aprovado_por | |
| `periodos_reaberturas` | periodo_id, justificativa (NOT NULL, min. 20 caracteres), reaberto_por, reaberto_em | |
| `titulos` | natureza (pagar/receber), parceiro_id, numero_documento, tipo_documento, competencia, emissao, vencimento, valor_bruto, valor_retencoes, valor_liquido (CHECK = bruto − retenções), categoria_id, centro_custo_id, descricao, situacao, motivo_cancelamento, origem (manual/caixa_entrada), caixa_entrada_id | trigger de período fechado; CHECK situacao='cancelado' ⇒ motivo; `pendente_documento` é **coluna calculada/visão**, não situação |
| `titulo_retencoes` | titulo_id, tipo_retencao_id, base, aliquota, valor | |
| `parcelas` | titulo_id, numero, vencimento, valor, valor_pago, situacao | soma das parcelas = valor líquido (trigger deferido) |
| `aprovacoes` | titulo_id, motivos_exigencia `text[]` (limite, parceiro_novo, dados_bancarios_alterados), solicitada_por/em, decisao (pendente/aprovado/recusado), aprovador_id, motivo_decisao, decidida_em | CHECK/trigger: aprovador ≠ criador do título e ≠ quem alterou dados bancários; recusa exige motivo |
| `baixas` | parcela_id, data_efetiva, conta_bancaria_id, valor_principal, juros, multa, desconto, tarifa, valor_total, comprovante_anexo_id, situacao (rascunho/concluida/estornada), estorno_de_id | concluir exige comprovante (CHECK); título a pagar com aprovação exigida só baixa se aprovado (trigger) |
| `transferencias` | conta_origem_id, conta_destino_id, data, valor, comprovante_anexo_id | |
| `extratos` | conta_bancaria_id, formato (ofx/csv), arquivo_hash (único por conta), periodo_inicio/fim, saldo_final, anexo_id | |
| `extrato_linhas` | extrato_id, data, valor (±), descricao, documento, fitid, hash_linha (único por conta) | |
| `conciliacoes` | extrato_linha_id, baixa_id \| lancamento_id \| transferencia_id, tipo (sugerida/confirmada), confirmada_por | uma linha → no máximo um vínculo ativo |
| `lancamentos` | data, competencia, historico, origem (titulo/baixa/transferencia/extrato/ajuste/estorno), origem_id, documento, tipo (automatico/ajuste/estorno), estorno_de_id, lote_exportacao_id | trigger de período fechado; `ajuste` só com perfil contador (RLS) |
| `partidas` | lancamento_id, conta_contabil_id, centro_custo_id, natureza D/C, valor (> 0), historico | trigger: conta analítica e ativa; **CONSTRAINT TRIGGER DEFERRABLE INITIALLY DEFERRED** soma D = soma C por lançamento no COMMIT |
| `anexos` | entidade, entidade_id, tipo_documento, pasta_id, graph_item_id, nome_original, nome_armazenado, tamanho, sha256, mime, enviado_por | `graph_item_id` nunca é selecionado por funções que respondem ao navegador |
| `pastas_sharepoint` | caminho (único), ano, mes, tipo, graph_item_id, somente_leitura | |
| `caixa_entrada` | graph_item_id, nome, sha256, recebido_em, situacao (novo/rascunho_criado/descartado/quarentena), titulo_id, detalhes jsonb | |
| `regras_alerta`, `alertas`, `alertas_vistos` | tipo, ativa, canais (teams/email/sino), parametros · ocorrências com severidade, entidade, mensagem · visto por usuário | |
| `layouts_exportacao` | nome, formato (csv/txt), separador, colunas jsonb, padrao | layout CSV padrão incluso |
| `exportacoes` | competencia, layout_id, arquivo_sha256, anexo_id, gerado_por, gerado_em, qtd_lancamentos | |
| `execucoes_rotina` | rotina (caixa_entrada, alertas, resumo, backup, restauracao), inicio, fim, status, mensagem | painel de saúde |

**Permissões do `app_runtime`**: SELECT/INSERT/UPDATE nas tabelas de negócio (sujeito a RLS forçado), **sem DELETE** em nenhuma tabela financeira, **só INSERT/SELECT** em `auditoria`, nenhum acesso direto a `sessoes` (só via funções).

## 5. Rotas

### Públicas
| Rota | Descrição |
|---|---|
| `/entrar` | Tela com a marca e botão "Entrar com Microsoft" |
| `/auth/microsoft` | Gera state, nonce e PKCE (cookies curtos `__Host-`), redireciona ao Entra |
| `/auth/callback` | Valida state, troca código, valida ID token (jose), checa grupos, cria sessão, audita |
| `/auth/sair` | Encerra sessão, audita, redireciona ao logout da Microsoft |
| `/auth/dev` | **Só existe** com `APP_ENV=development` e `DEV_LOGIN=true` (escolha de perfil de teste) |
| `/sem-acesso` | Usuário autenticado fora dos 4 grupos |
| `/robots.txt` | `Disallow: /` |
| `/api/saude` | 200/503 com `{status}` apenas (banco + Graph), sem detalhes |

### Autenticadas (`_authenticated`) — perfis com acesso
| Rota | Fin | Apr | Cont | TI |
|---|:-:|:-:|:-:|:-:|
| `/` Painel | ✔ | ✔ | ✔ | ver |
| `/cadastros/plano-de-contas` (+ importação CSV) | ver | ver | ✔ | ver |
| `/cadastros/categorias` | ✔ | ver | ✔ | ver |
| `/cadastros/centros-de-custo` | ✔ | ver | ✔ | ver |
| `/cadastros/parceiros`, `/cadastros/parceiros/$id` | ✔ | ver | ver | ver |
| `/cadastros/contas-bancarias` | ✔ | ver | ver | ver |
| `/titulos/pagar`, `/titulos/receber`, `/titulos/novo`, `/titulos/$id` | ✔ | ver | ver | ver |
| `/aprovacoes` | ver | ✔ | ver | ver |
| `/bancos/extratos`, `/bancos/conciliacao/$contaId`, `/bancos/transferencias` | ✔ | ver | ver | ver |
| `/caixa-entrada` | ✔ | — | — | ver |
| `/lancamentos`, `/lancamentos/$id` | ver | ver | ✔ | ver |
| `/lancamentos/ajuste` | — | — | ✔ | — |
| `/fechamento` | iniciar | aprovar/reabrir | reabrir | ver |
| `/exportacoes` | ver | ver | ✔ | ver |
| `/relatorios/*` (balancete, razao, diario, aging, fluxo-caixa, dre, retencoes, conciliacao) | ✔ | ✔ | ✔ | ver |
| `/auditoria` | — | ✔ | ✔ | ✔ |
| `/alertas` (lista completa do sino) | ✔ | ✔ | ✔ | ✔ |
| `/admin/usuarios`, `/admin/alertas`, `/admin/limites`, `/admin/integracoes`, `/admin/saude` | — | ver limites | — | ✔ |

### API (server routes)
| Rota | Uso |
|---|---|
| `POST /api/anexos` | upload multipart (sessão + perfil + Origin + rate limit + 20 MB + extensão + magic bytes) |
| `GET /api/anexos/$id` | download por streaming do Graph, conferindo sessão e permissão |
| `GET /api/exportacoes/$id` | download do arquivo do contador |
| `GET /api/relatorios/$tipo` | `?formato=csv|pdf&competencia=AAAA-MM` |
| `GET /api/saude` | monitor externo |

Toda rota de API sem sessão → **401** (testado).

## 6. Matriz de autorização (servidor + RLS)

| Ação | financeiro | aprovador | contador | ti |
|---|:-:|:-:|:-:|:-:|
| Ler dados financeiros | ✔ | ✔ | ✔ | ✔ (só leitura) |
| Cadastros (parceiros, contas bancárias) | ✔ | ✘ | ✘ | ✘ |
| Plano de contas, categorias/de-para, centros de custo | ✔ (exceto plano de contas) | ✘ | ✔ | ✘ |
| Títulos, parcelas, baixas, transferências, conciliação, anexos | ✔ | ✘ | ✘ | ✘ |
| Aprovar/recusar pagamento | ✘ | ✔ (nunca o próprio título nem quem alterou dados bancários) | ✘ | ✘ |
| Lançamento de ajuste / estorno de ajuste | ✘ | ✘ | ✔ | ✘ |
| Iniciar fechamento | ✔ | ✘ | ✔ | ✘ |
| Aprovar fechamento | ✘ | ✔ | ✘ | ✘ |
| Reabrir período (justificativa) | ✘ | ✔ | ✔ | ✘ |
| Exportar para o contador | ✘ | ✘ | ✔ | ✘ |
| Auditoria | ✘ | ✔ | ✔ | ✔ |
| Admin (integrações, regras de alerta, limites, saúde) | ✘ | ✘ | ✘ | ✔ |

Um usuário pode estar em mais de um grupo; as permissões se somam, **exceto** a segregação de funções por registro (quem criou/alterou não aprova).

## 7. Motor de lançamentos (resumo)

Função pura `gerarPartidas(evento, contasConfiguradas) → Partida[]`, uma por tipo de evento; o servidor grava cabeçalho + partidas na mesma transação; o banco confere o balanceamento no COMMIT.

| Evento | Débito | Crédito |
|---|---|---|
| Título a receber (competência) | Clientes (parceiro ou genérica) — líquido; Retenções a recuperar — retenções | Conta da categoria — bruto |
| Título a pagar (competência) | Conta da categoria — bruto | Fornecedores — líquido; Retenções a recolher — retenções |
| Recebimento | Banco — total recebido; Descontos concedidos; Tarifa | Clientes — principal; Juros/multa recebidos |
| Pagamento | Fornecedores — principal; Juros/multa pagos (desp. financeira); Tarifa (desp. bancária) | Banco — total; Descontos obtidos (receita financeira) |
| Transferência entre contas | Conta destino | Conta origem |
| Guia de imposto provisionada | Impostos a recolher | Banco |
| Linha só do extrato (tarifa, IOF, rendimento) | conforme a categoria escolhida | Banco (ou inverso) |
| Cancelamento / edição de título já lançado | **estorno** do lançamento original (+ novo lançamento, na edição) | |
| Ajuste (contador) | livre, balanceado, marcado `ajuste` | |

Histórico legível gerado pelo sistema, ex.: `Rec. NF 123 – Cliente X`, com link para a origem.

## 8. Fases

### Fase 1 — base, identidade, banco e documentos (até **04/12**) — ✅ concluída em 02/12
1. ✅ Projeto base: versões exatas, Vite explícito (sem pacote Lovable), `vite.config.ts` + `vercel.json` (Nitro/Vercel, Cron, rate limit — D37), TS estrito, ESLint/Prettier, `.gitignore`, `.env.example`.
2. ✅ Visual: `styles.css` da referência, fontes locais, componentes shadcn, `AppShell` adaptado (marca, seletor de competência com Aberto/Em fechamento/Fechado, sino, menu do usuário, ambiente no rodapé, menu móvel), `KpiCard`, `Field`, `KpiTile`, estados, página de erro com a marca, 404.
3. ✅ `src/server.ts`: HSTS, CSP com nonce (0 violações no navegador), nosniff, Referrer-Policy, frame-ancestors, Permissions-Policy, X-Robots-Tag, `robots.txt`, cabeçalhos dos estáticos (`routeRules`); CSRF no `start.ts`; handler `scheduled` (esqueleto).
4. ✅ Migrations 0001–0004 (papéis, usuários, sessões, auditoria, configurações, plano de contas, centros de custo, categorias, retenções, parceiros + histórico bancário, contas bancárias, períodos + reaberturas, anexos, pastas, execuções, regras de alerta, alertas) com RLS forçado, carimbo, auditoria e proibição de exclusão. Runner com checksum.
5. ✅ Login Entra ID (`arctic` + `jose`), sessão 30 min/10 h, sincronização de usuário, "Sem acesso", auditoria de login/falha/logout/acesso negado, login de teste só em desenvolvimento (+ barreira no build e no CI).
6. ✅ Middleware `exigirSessao`/`comPerfil`, transação com contexto RLS derivado da sessão no banco.
7. ✅ Graph: token app-only com cache, estrutura de pastas, nome padronizado, upload (PUT até 4 MB; sessão de upload acima), metadados, `POST /api/anexos`, `GET /api/anexos/$id`, tela `/admin/integracoes`. *Não testado contra o SharePoint real (aguarda o registro no Entra).*
8. ✅ CI: lint, typecheck, Vitest, testes de banco (Postgres 17), build + verificação do login de teste, `bun audit`, gitleaks, Semgrep (+ regras próprias), Dependabot; workflow de deploy.
9. ✅ Testes: 44 unitários (dinheiro, CPF/CNPJ inclusive alfanumérico, competência, nome de arquivo, magic bytes, matriz de perfis, ID token, cabeçalhos) e 24 de banco (RLS por perfil, sem DELETE, auditoria imutável, sessões, períodos, de-para, golpe do PIX registrado).
10. ✅ Docs iniciais: README, ENTRA-ID, OPERACAO, SEGURANCA (checklist OWASP), DECISOES.

### Fase 2 — operação financeira (até **11/12**)
1. 🟨 Migrations: ✅ `lancamentos` e `partidas` (0007, débito = crédito deferido, estorno); ⬜ `titulos`, `titulo_retencoes`, `parcelas`, `aprovacoes`, `baixas`, `transferencias`, `extratos`, `extrato_linhas`, `conciliacoes`, `caixa_entrada`, com triggers (balanceamento deferido, conta analítica, período fechado, de-para obrigatório, aprovação antes da baixa, comprovante obrigatório).
2. ⬜ Telas de cadastros (com importação CSV do plano de contas e validação de CPF/CNPJ).
3. ⬜ Contas a pagar/receber: criar, editar enquanto aberto, parcelar, cancelar com motivo, anexar, "pendente de documento".
4. ⬜ Aprovação: regras (limite, parceiro novo, dados bancários recentes), tela do aprovador, segregação de funções.
5. ⬜ Baixas (parcial; juros, multa, desconto, tarifa separados; comprovante obrigatório) e transferências.
6. ⬜ Motor de lançamentos automáticos + tela de lançamentos + ajuste do contador + estorno.
7. ⬜ Extratos OFX/CSV (mapeamento de colunas, hash anti-duplicidade), sugestões de conciliação (valor, ±3 dias, documento), lançamento direto de linhas só do extrato, saldo sistema × extrato.
8. ⬜ Caixa de entrada: Cron a cada 15 min, leitura de XML NF-e/NFS-e, título em rascunho, quarentena.
9. ⬜ Painel com KPIs reais.
10. ⬜ Testes: partidas de cada evento, débito = crédito, período fechado, de-para, regras de aprovação, parser OFX, parser NF-e.

### Fase 3 — fechamento, saídas, operação (até **17/12**)
1. ⬜ Fechamento: checklist automático, aprovação, bloqueio, exportação e relatórios gravados em `Fechamento`, pasta do mês somente leitura, reabertura com justificativa.
2. ⬜ Exportação com `layouts_exportacao` (CSV padrão), hash e registro.
3. ⬜ Relatórios (tela + CSV + PDF): balancete, razão, diário, aging, fluxo de caixa, DRE por centro de custo, retenções, conciliação.
4. ⬜ Alertas em tempo real (Teams webhook e/ou e-mail Graph), sino com "marcar como visto", resumo semanal por Cron, telas admin de regras e limites.
5. ⬜ `/api/saude`, `/admin/saude`, logs estruturados.
6. ⬜ Backup diário (pg_dump → age → SharePoint `_Backups`, retenção 30 diários/12 mensais) e restauração mensal em branch temporária com verificações; alerta em falha.
7. ⬜ Documentação: README, OPERACAO (deploy, restauração, bloquear usuário, rotação de segredos, incidentes/ANPD), SEGURANCA (OWASP Top 10 item a item), DECISOES.
8. ⬜ Playwright completo: navegação por perfil, acesso negado, 401 em todas as APIs, download negado, "venda a prazo" e "despesa com juros" até o balancete, golpe do PIX barrado; seed de um mês.
9. ⬜ Revisão de segurança final com relatório.

**Ordem de corte se apertar** (com aviso antecipado): primeiro DRE/aging/retenções e PDF dos relatórios (mantendo CSV), depois a caixa de entrada automática. Nunca: segurança, auditoria, backup, motor contábil.

## 9. O que eu preciso de você (bloqueios externos)

| Item | Quando é necessário |
|---|---|
| Registro do app no Entra ID (locatário único, redirect `/auth/callback`, segredo, declaração `email`, permissões `openid`/`profile`/`email`/`User.Read`; sem grupos nem funções) — `docs/ENTRA-ID.md` §1–3 | Para testar o login real (até lá, login de teste em dev) |
| Biblioteca `Sistema Financeiro` no site FINANCEIRO, concessão `Sites.Selected` e o `GRAPH_SITE_ID` — `docs/ENTRA-ID.md` §5 | Para testar o SharePoint real |
| Branch `main` no GitHub (padrão e protegida), environments `testes`/`producao` com `DATABASE_URL_MIGRATIONS`, `VERCEL_TOKEN`, `VERCEL_ORG_ID`, `VERCEL_PROJECT_ID` | Para o primeiro deploy pelo fluxo com CI e aprovação |
| Senhas dos papéis `app_runtime`/`app_backup` em cada branch do Neon (`docs/OPERACAO.md`) e primeiro administrador (`bun run criar-administrador`) | Antes do primeiro login real |
| Plano de contas do escritório, layout de exportação, regime tributário e retenções | Fase 2/3 (até lá, plano e layout de exemplo) |
| Valor-limite de aprovação e categorias definidos com o gestor | Fase 2 |
| 2FA e DNSSEC no Registro.br | Recomendado, sem prazo do sistema |
| Webhook do Teams e caixa de envio para alertas | Fase 3 |
| Chave pública `age` para o backup (a privada fica com você, fora do repositório) | Fase 3 |
