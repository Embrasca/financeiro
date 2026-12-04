# Segurança — Sistema Financeiro Embrasca

> Situação: **Fase 1 concluída** (02/12/2026). A revisão final, com relatório, será feita na Fase 3.
> Legenda: ✅ implementado e testado · 🟨 parcial · ⬜ fase seguinte.

## OWASP Top 10 (2021) aplicado ao sistema

### A01 — Controle de acesso quebrado
| Controle | Onde | Status |
|---|---|---|
| Toda server function exige sessão válida e o perfil da ação (`comPerfil`) | `src/lib/middleware.ts`, matriz em `src/lib/perfis.ts` | ✅ |
| Rotas de API conferem sessão (401) e perfil (403) | `src/lib/server/middleware.server.ts`, `src/routes/api/**` | ✅ |
| RLS **forçado** em todas as tabelas; `app_runtime` sem BYPASSRLS | `db/migrations/0001–0004` | ✅ testado (`db/testes/seguranca.test.ts`) |
| Usuário e perfis **derivados da sessão dentro do banco** (`app.sessao` → `usuario_atual()`); definir uma variável não basta para virar outro usuário | `0002_identidade_auditoria.sql` | ✅ testado |
| Sem `DELETE` para o runtime; triggers impedem exclusão até pelo dono | migrations | ✅ testado |
| Segregação de funções: quem iniciou o fechamento não o aprova; quem alterou dados bancários não os confirma | triggers `periodos_transicao`, `historico_bancario_confirmar` | ✅ testado |
| Perfil `ti` só lê dados financeiros; não lança, aprova, exporta nem fecha | `perfis.ts` + políticas RLS | ✅ testado |
| Download só pela rota protegida; item id e links do SharePoint nunca chegam ao navegador | `src/routes/api/anexos/$id.ts`; regra Semgrep `item-id-do-sharepoint-exposto` | ✅ |
| Navegação por perfil na interface (conveniência, não proteção) | `src/lib/guarda-rota.ts`, `app-shell.tsx` | ✅ |

### A02 — Falhas criptográficas
| Controle | Onde | Status |
|---|---|---|
| HTTPS obrigatório + HSTS (2 anos, includeSubDomains, preload) | `src/lib/server/seguranca.server.ts`, `routeRules` em `vite.config.ts` | ✅ |
| Cookie de sessão `__Host-`, HttpOnly, Secure, SameSite=Lax | `src/lib/server/cookies.server.ts` | ✅ |
| ID de sessão de 256 bits; banco guarda só o HMAC-SHA256 (vazamento do banco não sequestra sessões) | `sessao.server.ts` | ✅ |
| Criptografia só por bibliotecas e WebCrypto (`arctic`, `jose`, `crypto.subtle`) | — | ✅ |
| Backups criptografados com `age` | workflow de backup | ⬜ Fase 3 |

### A03 — Injeção
| Controle | Onde | Status |
|---|---|---|
| Consultas sempre parametrizadas | todo `*.query(...)`; regra Semgrep `sql-com-interpolacao` no CI | ✅ |
| Entrada validada com zod no servidor (server functions e rotas de API) | `.validator(...)`, `src/routes/api/anexos/index.ts` | ✅ |
| Saída tratada como texto; `dangerouslySetInnerHTML` proibido (ESLint + Semgrep) | `eslint.config.js`, `.semgrep/regras.yml` | ✅ |
| Nomes de arquivo higienizados (sem acentos nem caracteres especiais) | `src/lib/dominio/nome-arquivo.ts` | ✅ testado |

### A04 — Design inseguro
| Controle | Onde | Status |
|---|---|---|
| Regras contábeis garantidas pelo banco (balanceamento, período fechado, de-para, sem exclusão) | migrations (fase 1: período/de-para/exclusão) | 🟨 balanceamento na Fase 2 |
| Golpe do PIX: alteração bancária gera histórico, alerta crítico e exigirá aprovação | trigger `parceiros_registrar_historico` | 🟨 bloqueio do pagamento na Fase 2 |
| Login de teste impossível em produção (3 barreiras: `import.meta.env.DEV`, build falha com `DEV_LOGIN`, CI procura o marcador no bundle) | `vite.config.ts`, `scripts/verificar-build.ts`, `ci.yml` | ✅ testado |

### A05 — Configuração incorreta de segurança
| Controle | Onde | Status |
|---|---|---|
| CSP com nonce por requisição; scripts só do próprio domínio; sem `unsafe-eval`; `frame-ancestors 'none'`; `object-src 'none'`; `base-uri 'none'` | `seguranca.server.ts`, `src/server.ts`, `src/router.tsx` | ✅ verificado no navegador (0 violações) |
| `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`, `X-Frame-Options`, `X-Robots-Tag` + `robots.txt` | idem | ✅ testado |
| Erros genéricos para o usuário; detalhes só no log (sem dados pessoais nem segredos) | `src/lib/server/erros.ts`, `log.server.ts`, `tratar-erros.ts` | ✅ |
| Página de erro com a marca, sem scripts | `src/lib/error-page.ts` | ✅ |
| `style-src 'unsafe-inline'` | necessário para estilos inline do Radix/sonner; risco baixo (não executa código) | aceito |

### A06 — Componentes vulneráveis
| Controle | Onde | Status |
|---|---|---|
| Versões exatas, `minimumReleaseAge` de 7 dias | `bunfig.toml`, `package.json` | ✅ |
| `bun audit --audit-level=high` no CI (equivalente ao `npm audit`) | `ci.yml` | ✅ (override de `ws` 8.23.1, usado só pelas ferramentas de desenvolvimento) |
| Dependabot (bun + GitHub Actions) | `.github/dependabot.yml` | ✅ |

### A07 — Falhas de identificação e autenticação
| Controle | Onde | Status |
|---|---|---|
| Sem senha própria: só Entra ID (OIDC, code + PKCE) | `src/integrations/entra/oidc.server.ts` | ✅ |
| ID token validado: assinatura (JWKS do tenant), `iss`, `aud`, `exp`/`nbf`, `nonce`, `state`, `tid` | idem | ✅ testado (`oidc.test.ts`) |
| Só conta da Embrasca (locatário único + `tid`) **e** cadastrada no sistema; vínculo pelo `oid` no 1º login; perfis só pelo administrador de acessos | `usuario_entrar`, `usuario_cadastrar`/`usuario_alterar` (migração 0005), `admin/usuarios.tsx` | ✅ testado (`seguranca.test.ts`) |
| Segundo fator obrigatório: Microsoft Authenticator (força de autenticação); recusa se `amr` não tiver `mfa` | `docs/ENTRA-ID.md` §4 | ✅ (política no Entra pendente) |
| Conta da Embrasca sem cadastro, desativada ou sem perfil → "Sem acesso"; tela *Acessos* com o motivo e o e-mail da tentativa | `routes/auth/callback.ts`, `admin/acessos.tsx` | ✅ |
| Sessão: 30 min sem uso, 10 h no máximo, validada no banco | `sessao_validar` | ✅ testado |
| Logout encerra a sessão e sai da Microsoft | `routes/auth/sair.ts` (somente POST) | ✅ |
| Rate limiting em login e upload | bindings `LIMITE_LOGIN`/`LIMITE_UPLOAD` + regra de WAF | ✅ (regra de WAF a configurar) |
| Alerta de várias falhas de login | | ⬜ Fase 3 |

### A08 — Falhas de integridade de software e dados
| Controle | Onde | Status |
|---|---|---|
| CSRF: `Sec-Fetch-Site`/`Origin` conferidos em toda mutação + SameSite=Lax | `src/start.ts` | ✅ testado (POST de outra origem → 403) |
| Cookie do fluxo OIDC assinado (HMAC) | `oidc.server.ts` | ✅ testado |
| Migrations com checksum (alteração após aplicar é recusada) | `scripts/migrar.ts` | ✅ |
| Anexos com SHA-256 e conteúdo conferido por magic bytes | `api/anexos`, `magic-bytes.ts` | ✅ testado |
| Deploy de produção só da `main` após CI verde, com aprovação | `.github/workflows/deploy.yml` | ✅ |

### A09 — Falhas de registro e monitoramento
| Controle | Onde | Status |
|---|---|---|
| Auditoria somente inclusão (antes/depois, usuário, IP, user-agent) por trigger | `auditar()`, `auditoria_imutavel()` | ✅ testado |
| Login, falha, logout, acesso negado e download auditados | `registrar_acesso`, `api/anexos/$id.ts` | ✅ |
| Logs estruturados sem dados pessoais; logs da Vercel | `log.server.ts` | ✅ |
| `/api/saude` para monitor externo | `routes/api/saude.ts` | ✅ |
| Alertas em tempo real (Teams/e-mail) e resumo semanal | | ⬜ Fase 3 |

### A10 — SSRF
| Controle | Onde | Status |
|---|---|---|
| Saídas HTTP só para hosts fixos (login.microsoftonline.com, graph.microsoft.com, URL de upload do próprio Graph) | `graph.server.ts`, `sharepoint.server.ts` | ✅ |
| Download segue o redirecionamento do Graph manualmente, sem reenviar o token | `baixarArquivo` | ✅ |

## Limites conhecidos do modelo (aceitos)
1. As funções de entrada (`usuario_entrar`, `sessao_criar`, `registrar_acesso`, `sessao_sistema_abrir`, `limite_consumir`) podem ser chamadas pelo `app_runtime`. Quem controlar o servidor (código ou segredo `DATABASE_URL`) consegue criar sessões. O RLS protege contra **erros de autorização** na aplicação, não contra o comprometimento total do servidor. Mitigações: segredos só na Vercel (marcados como Sensitive), deploy com aprovação, auditoria de todo login.
2. O perfil técnico `sistema` (rotinas agendadas) tem políticas estreitas: caixa de entrada, alertas e execuções.

## Pendências por fase
- Fase 2: balanceamento deferido, período fechado em títulos/baixas/lançamentos, aprovação obrigatória antes da baixa, comprovante obrigatório.
- Fase 3: alertas (incluindo falhas de login), backup criptografado e teste de restauração, Playwright completo (401 em todas as APIs, acesso negado por perfil), revisão final.

## E-mail de alertas pelo Graph
Se for usado `Mail.Send` (permissão de aplicativo), é **obrigatório** restringir a uma única caixa de envio, via *Application Access Policy* (`New-ApplicationAccessPolicy -AccessRight RestrictAccess`) ou *RBAC for Applications* no Exchange Online. Sem isso, o aplicativo poderia enviar e-mail como qualquer pessoa da empresa.
