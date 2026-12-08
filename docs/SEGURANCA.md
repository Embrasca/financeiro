# Segurança — Sistema Financeiro Embrasca

> Situação: **Fase 1 concluída** (02/12/2026). A revisão final, com relatório, será feita na Fase 3.
> Legenda: ✅ implementado e testado · 🟨 parcial · ⬜ fase seguinte.

## OWASP Top 10 (2021) aplicado ao sistema

### A01 — Controle de acesso quebrado
| Controle | Onde | Status |
|---|---|---|
| Toda server function exige sessão válida e o perfil da ação (`comPerfil`) | `src/lib/middleware.ts`, matriz em `src/lib/perfis.ts` | ✅ |
| Rotas de API conferem sessão (401) e perfil (403) | `src/lib/server/middleware.server.ts`, `src/routes/api/**` | ✅ |
| RLS **forçado** em todas as tabelas; `app_runtime` sem BYPASSRLS | `db/migrations/0001–0008` | ✅ testado (`db/testes/seguranca.test.ts`) |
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
| Regras contábeis garantidas pelo banco: débito = crédito no COMMIT, partidas só junto com o lançamento, lançamento imutável, estorno espelhado e único, período fechado, conta analítica, de-para, sem exclusão | `0003`, `0007_lancamentos_partidas.sql` | ✅ testado (`db/testes/contabil.test.ts`) |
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
| Segundo fator: **não exigido pelo sistema** (decisão do responsável, D38); a autenticação da conta fica com o Microsoft 365 | `docs/ENTRA-ID.md` §4 | ⚠️ risco aceito |
| Conta da Embrasca sem cadastro, desativada ou sem perfil → "Sem acesso"; tela *Acessos* com o motivo e o e-mail da tentativa | `routes/auth/callback.ts`, `admin/acessos.tsx` | ✅ |
| Sessão: 30 min sem uso, 10 h no máximo, validada no banco | `sessao_validar` | ✅ testado |
| Logout encerra a sessão e sai da Microsoft | `routes/auth/sair.ts` (somente POST) | ✅ |
| Rate limiting em login e upload | `limite_consumir` (migração 0006) + regras do Vercel Firewall | ✅ (regras do Firewall a configurar) |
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
| Consulta da trilha (quem, quando, IP, campos antes → depois), só para aprovador, contador e TI; sem `graph_item_id` nem `oid_entra` | `routes/_authenticated/auditoria.tsx`, `lib/auditoria.functions.ts` | ✅ |
| Alerta crítico quando perfis ou o papel de administrador mudam (destaque se for o próprio administrador) | `0008_alerta_perfis.sql` | ✅ testado |
| Logs estruturados sem dados pessoais; logs da Vercel | `log.server.ts` | ✅ |
| `/api/saude` para monitor externo | `routes/api/saude.ts` | ✅ |
| Alertas em tempo real (Teams/e-mail) e resumo semanal | | ⬜ Fase 3 |

### A10 — SSRF
| Controle | Onde | Status |
|---|---|---|
| Saídas HTTP só para hosts fixos (login.microsoftonline.com, graph.microsoft.com, URL de upload do próprio Graph) | `graph.server.ts`, `sharepoint.server.ts` | ✅ |
| Download segue o redirecionamento do Graph manualmente, sem reenviar o token | `baixarArquivo` | ✅ |

## Limites conhecidos do modelo (aceitos)
0. **Sem segundo fator pelo sistema (D38).** Quem tiver a senha de uma conta Microsoft 365 da Embrasca **cadastrada** no sistema entra com os perfis dela. A proteção da conta depende da configuração do Microsoft 365.
1. As funções de entrada (`usuario_entrar`, `sessao_criar`, `registrar_acesso`, `sessao_sistema_abrir`, `limite_consumir`) podem ser chamadas pelo `app_runtime`. Quem controlar o servidor (código ou segredo `DATABASE_URL`) consegue criar sessões. O RLS protege contra **erros de autorização** na aplicação, não contra o comprometimento total do servidor. Mitigações: segredos só na Vercel (marcados como Sensitive), deploy com aprovação, auditoria de todo login.
2. O perfil técnico `sistema` (rotinas agendadas) tem políticas estreitas: caixa de entrada, alertas e execuções.

## Pendências por fase
- Fase 2: período fechado em títulos e baixas, aprovação obrigatória antes da baixa, comprovante obrigatório (balanceamento e período fechado em lançamentos: ✅ migração 0007).
- Fase 3: alertas (incluindo falhas de login), backup criptografado e teste de restauração, Playwright completo (401 em todas as APIs, acesso negado por perfil), revisão final.

## E-mail de alertas pelo Graph
Se for usado `Mail.Send` (permissão de aplicativo), é **obrigatório** restringir a uma única caixa de envio, via *Application Access Policy* (`New-ApplicationAccessPolicy -AccessRight RestrictAccess`) ou *RBAC for Applications* no Exchange Online. Sem isso, o aplicativo poderia enviar e-mail como qualquer pessoa da empresa.

## Revisões de código semanais

### 08/12/2026 — OWASP Top 10 (alterações de 02/12 a 08/12)

Escopo: acesso cadastrado no sistema (migração 0005, `usuarios.functions.ts`, tela *Usuários e perfis*, `auth/callback`), hospedagem na Vercel (Nitro, `vercel.json`, `/api/rotinas`, migração 0006, IP do cliente, workflow de deploy) e o trabalho do dia (migrações 0007 e 0008, tela de auditoria, biblioteca do SharePoint, remoção da exigência de MFA).

| # | Categoria | Achado | Situação |
|---|---|---|---|
| R1 | A04/A09 | O administrador de acessos pode dar a si mesmo perfis financeiros (ex.: aprovador); ficava só na auditoria, sem aviso. | ✅ Corrigido: alerta crítico ao aprovador e à TI (0008, D41). |
| R2 | A04 | Código de erro `EMB13` já usado pela 0005 (cadastro inválido); o estorno usaria o mesmo código com outro sentido. | ✅ Corrigido: estorno inválido = `EMB14`. |
| R3 | A05 | O sistema usaria a biblioteca padrão do site FINANCEIRO, misturando arquivos com as pastas 01_…10_ da empresa. | ✅ Corrigido: biblioteca própria, sem recurso à padrão (D39). |
| R4 | A05 | O repositório não tem a branch `main`; o deploy de produção só roda a partir dela, então hoje não há caminho de produção com CI e aprovação. | ⬜ Criar a `main` a partir da branch de trabalho, torná-la padrão e proteger (PR obrigatório + CI verde). |
| R5 | A07 | Primeiro login vincula o cadastro pela claim `email` (ou `preferred_username`). Num locatário único só administradores do Entra alteram esses atributos; convidados (B2B) trazem o e-mail da conta de origem. | ⚠️ Aceito: risco restrito a administradores do Entra; vínculo e e-mail ficam na auditoria, e *Desvincular* desfaz. Para convidados, cadastrar exatamente o e-mail com que entram. |
| R6 | A07 | Sem segundo fator exigido pelo sistema. | ⚠️ Aceito pelo responsável (D38). |
| R7 | A01 | Conferido: cadastro, alteração e desvinculação só por funções `SECURITY DEFINER` que exigem administrador; ninguém escreve direto em `usuarios`; administrador não se desativa; desativar encerra sessões. | ✅ Sem achado (testado). |
| R8 | A02/A05 | Conferido: `/api/rotinas` exige `CRON_SECRET` ≥ 32 caracteres, comparação em tempo constante; segredos locais só em `.env.local` (fora do Git), nunca `VITE_*`; deploy automático por Git desligado; deploy só por push na `main` do próprio repositório. | ✅ Sem achado. |
| R9 | A03 | Conferido: consultas novas parametrizadas (busca da auditoria com `ILIKE` parametrizado; filtro de tabela validado por lista fechada). | ✅ Sem achado. |
| R10 | A07 | Conferido: limite de tentativas no banco "falha aberto" se o banco cair (o login também falharia); o Vercel Firewall continua limitando. IP vem de `x-real-ip`, definido pela Vercel. | ✅ Aceitável. |
