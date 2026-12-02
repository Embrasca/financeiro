# Registro de decisões

Decisões tomadas onde a especificação não definia, seguindo a regra "mais seguro e mais simples". Cada uma pode ser revista; as marcadas **(confirmar)** aguardam o responsável.

| # | Data | Decisão | Motivo |
|---|---|---|---|
| D01 | 02/12/2026 | A referência fica em `referencia/event-sustain-hub/` **fora do Git** (no `.gitignore`), e o `.env` dela foi descartado. **(confirmar)** | Ela tem chaves do Supabase, IDs de projeto e e-mails pessoais em migrations; serve só como consulta. |
| D02 | 02/12/2026 | O guia `docs/Sistema-Financeiro-Embrasca.html` não foi fornecido; o plano segue só a especificação. **(confirmar)** | Arquivo ausente no repositório e no zip. |
| D03 | 02/12/2026 | Um usuário pode ter **vários perfis** (um por grupo do Entra); as permissões se somam e a segregação de funções vale por registro. | Contador e aprovador podem ser a mesma pessoa numa empresa pequena; a regra "quem criou não aprova" continua garantida. |
| D04 | 02/12/2026 | O perfil `ti` **não lê dados financeiros** (títulos, cadastros, lançamentos); só admin, saúde e auditoria. | Menor privilégio; a especificação só concede a ele integrações, saúde e auditoria. |
| D05 | 02/12/2026 | Grupos vêm da claim `groups` configurada como "grupos atribuídos ao aplicativo" no Entra. | Evita o excesso de grupos (*overage*) e dispensa a permissão `GroupMember.Read.All` no Graph. |
| D06 | 02/12/2026 | O segundo fator é exigido por **Acesso Condicional** no Entra (política obrigatória para o app). A aplicação também recusa o login se a claim `amr` estiver presente e não contiver `mfa`. **(confirmar)** | O ID token v2 nem sempre traz `amr`; o Acesso Condicional é a forma confiável. |
| D07 | 02/12/2026 | O cookie guarda um ID aleatório de 256 bits; o banco guarda só o **hash SHA-256**. A tabela `sessoes` só é acessada por funções `SECURITY DEFINER`. | Um vazamento do banco não permite sequestrar sessões. |
| D08 | 02/12/2026 | Dinheiro em **centavos inteiros** no TypeScript; `numeric(14,2)` no banco. | Evita erro de ponto flutuante sem acrescentar uma biblioteca decimal. |
| D09 | 02/12/2026 | "Pendente de documento" é um **indicador calculado**, não um valor da situação do título. | A especificação define a lista de situações; o indicador convive com qualquer uma delas. |
| D10 | 02/12/2026 | Editar valores de um título já lançado gera **estorno + novo lançamento**; nunca altera partidas. | Exclusão e alteração de lançamentos são proibidas; a trilha fica completa. |
| D11 | 02/12/2026 | O balanceamento é verificado por `CONSTRAINT TRIGGER ... DEFERRABLE INITIALLY DEFERRED` em `partidas`. | Permite inserir as partidas uma a uma e conferir no COMMIT, como pede a especificação. |
| D12 | 02/12/2026 | Terceiro papel no Postgres, `app_backup` (somente leitura + BYPASSRLS), usado apenas pelo `pg_dump` no GitHub Actions. | Com RLS forçado, o `pg_dump` falha sem BYPASSRLS; não convém dar isso ao `app_owner` no CI de backup nem ao runtime. |
| D13 | 02/12/2026 | As rotinas Cron rodam com o perfil técnico `sistema` (usuário "Sistema"), com políticas RLS específicas e estreitas. | As rotinas precisam gravar caixa de entrada, alertas e execuções sem um usuário humano. |
| D14 | 02/12/2026 | Upload por **rota de API multipart** (`POST /api/anexos`), não por server function em base64. | Base64 aumenta o tamanho em 33% e consome memória do Worker com arquivos de 20 MB. |
| D15 | 02/12/2026 | `APP_ENV` vale `development` só localmente. Os dois ambientes publicados (`testes`, `producao`) rodam com `APP_ENV=production`, e o rodapé usa `AMBIENTE` (`testes`/`producao`). | O login de teste nunca pode existir em ambiente publicado, nem no de testes. |
| D16 | 02/12/2026 | O login de teste é importado dinamicamente atrás de `import.meta.env.DEV`. O build falha se `DEV_LOGIN` existir no ambiente ou em `.dev.vars`, e o CI procura o marcador do login de teste no bundle. | Três barreiras independentes. |
| D17 | 02/12/2026 | Fontes Sora e Manrope servidas do próprio domínio (`public/fonts`, licença OFL). | Permite `font-src 'self'` na CSP; a referência carregava a Sora do Google. |
| D18 | 02/12/2026 | CSP com **nonce por requisição** para os scripts de hidratação do TanStack Start; sem `unsafe-eval` e sem `unsafe-inline` em scripts. Estilos inline do Radix podem exigir `style-src 'self' 'unsafe-inline'` (risco baixo, registrado em SEGURANCA.md). | Atende "scripts só do próprio domínio" sem quebrar o SSR. |
| D19 | 02/12/2026 | Migrations em SQL puro + runner próprio com tabela `_migracoes` (nome + checksum). O driver `pg` é usado só em scripts e testes; no Worker, `@neondatabase/serverless`. | Sem ORM; o SQL fica legível no estilo da referência, e os testes de banco rodam também num Postgres local. |
| D20 | 02/12/2026 | Gerenciador de pacotes **bun**, como na referência, com `minimumReleaseAge` de 24 h e versões exatas. **(confirmar)** | Reaproveita a proteção contra pacotes recém-publicados que a referência já usa. |
| D21 | 02/12/2026 | Limites de aprovação editáveis pelo `ti` (conforme a especificação), mas **toda alteração gera alerta para os aprovadores** e fica na auditoria. **(confirmar)** | Mudar o limite é um vetor de fraude; a especificação põe a função no Admin. |
