# Configuração do Microsoft Entra ID e do SharePoint

Passo a passo para quem administra o Microsoft 365 da Embrasca. Ao final, você terá os valores das variáveis `ENTRA_TENANT_ID`, `ENTRA_CLIENT_ID`, `ENTRA_CLIENT_SECRET`, `ENTRA_REDIRECT_URI` e `GRAPH_SITE_ID` — e, se a biblioteca tiver outro nome, `GRAPH_LIBRARY` (veja `.env.example`). **Nenhum valor secreto vai para o repositório**: cadastre-os nas variáveis de ambiente do projeto na Vercel (ver `docs/OPERACAO.md`).

> Recomendação: crie **dois registros de aplicativo**, um para **Testes** (com redirect para o endereço de testes e `http://localhost:3000`) e outro para **Produção** (somente `https://financeiro.embrasca.com.br`). Assim, um segredo de testes vazado não abre a produção.

## 1. Registrar o aplicativo

1. Portal Entra (entra.microsoft.com) › **Identidade › Aplicativos › Registros de aplicativo › Novo registro**.
2. Nome: `Embrasca Financeiro` (ou `Embrasca Financeiro — Testes`).
3. Tipos de conta: **Somente contas deste diretório organizacional** (locatário único).
4. URI de redirecionamento (plataforma **Web**):
   - Produção: `https://financeiro.embrasca.com.br/auth/callback`
   - Testes: `https://<endereço de testes>/auth/callback` e `http://localhost:3000/auth/callback`
5. Anote: **ID do aplicativo (cliente)** → `ENTRA_CLIENT_ID`; **ID do diretório (locatário)** → `ENTRA_TENANT_ID`; a URI de redirecionamento → `ENTRA_REDIRECT_URI`.

## 2. Segredo do cliente

**Certificados e segredos › Novo segredo do cliente** (validade máxima de 12 meses; anote a data de renovação em `docs/OPERACAO.md`). Copie o **Valor** uma única vez → `ENTRA_CLIENT_SECRET`.

## 3. Quem pode entrar e com qual perfil (cadastro no sistema)

São **duas travas**, e a pessoa precisa passar pelas duas:

1. **Conta Microsoft 365 da Embrasca** — garantida pelo Entra: o aplicativo é de **locatário único** (passo 1.3), e o sistema confere o `tid` do token. Conta pessoal (outlook.com, hotmail) ou de outra empresa é recusada pela Microsoft.
2. **Cadastro no sistema** — o administrador cadastra a pessoa pelo **e-mail** em *Administração › Usuários e perfis* e marca os perfis (Financeiro, Aprovador, Contador, TI). Sem cadastro ativo, a pessoa **não entra**, mesmo com conta Microsoft válida (aparece como *Recusado* em *Acessos*).

No primeiro login, a conta Microsoft com o e-mail cadastrado é **vinculada** ao cadastro (pelo identificador imutável `oid`). Daí em diante vale o vínculo, não o e-mail.

Configuração no Entra (nada de funções nem de grupos):

1. **Funções de aplicativo**: não crie nenhuma (se existirem de uma configuração anterior, podem ser apagadas — o sistema ignora a claim `roles`).
2. **Aplicativos empresariais › Embrasca Financeiro › Propriedades**: *Atribuição necessária?* = **Não** (o controle de quem entra fica no cadastro do sistema). Se quiser uma trava extra, pode deixar **Sim** e adicionar cada pessoa em *Usuários e grupos* (sem escolher função) — aí terá de liberar a pessoa nos dois lugares.
3. **Configuração do token › Adicionar declaração opcional › ID › `email`**. O sistema usa `email` (ou, na falta, `preferred_username`) só para achar o cadastro no primeiro login.
4. **Permissões de API** (delegadas): `openid`, `profile`, `email`, `User.Read` → **Conceder consentimento do administrador**.

**Contador de fora da empresa**: precisa de uma conta no diretório da Embrasca — uma conta Microsoft 365 da Embrasca (ex.: `contador@embrasca.com.br`) ou um **convidado** (B2B). No cadastro do sistema use o e-mail com que ele entra.

**Primeiro administrador** (uma vez só): `bun run criar-administrador` (`docs/OPERACAO.md`). Depois disso, tudo é feito pela tela.

Para tirar o acesso de alguém: em *Usuários e perfis*, desmarque **Acesso ativo** — as sessões abertas caem na hora.

## 4. Segundo fator

O sistema **não exige** segundo fator nem Microsoft Authenticator (DECISOES D38). A pessoa clica em *Entrar com Microsoft* e entra com a conta Microsoft 365 dela, do jeito que a Microsoft já pede hoje para essa conta. Quem decide se ela entra é o cadastro no sistema (§3). Não é preciso criar política de Acesso Condicional para o sistema.

## Onde ver problemas de login

- **No sistema** (perfis TI, Aprovador, Contador): *Controle › Acessos (logins)* mostra cada entrada, saída e falha, com o motivo e o que fazer.
- **No Entra**: *Aplicativos empresariais › Embrasca Financeiro › Logs de entrada* — inclusive de quem foi barrado antes de chegar ao sistema (conta de fora da Embrasca).

## 5. SharePoint: biblioteca do sistema e permissão (Sites.Selected)

O site **FINANCEIRO** (`https://embrascabr.sharepoint.com/sites/FINANCEIRO`) já existe. A biblioteca *Documentos Compartilhados* dele guarda as pastas da empresa (`01_INSTITUCIONAL_CADASTRAL` … `10_ATIVOS_IMOVEIS_SEGUROS`) e **não é usada pelo sistema**. O sistema usa uma biblioteca própria no mesmo site (DECISOES D39).

### 5.1 Criar a biblioteca (no navegador, como proprietário do site)

1. Abra o site › **Novo › Biblioteca de documentos** › nome **`Sistema Financeiro`** › *Criar*.
2. **Colunas** (na biblioteca: *+ Adicionar coluna › Uma linha de texto*), com estes nomes exatos: `NumeroTitulo`, `TipoDocumento`, `Valor`, `Competencia`, `CNPJ`, `Situacao`. (Alternativa: deixe o botão *Criar colunas de metadados* da tela *Integrações* criá-las — exige a permissão `Manage` no passo 5.2.)
3. **Permissões** (⚙️ › *Configurações da biblioteca* › *Permissões para esta biblioteca de documentos* › *Parar de Herdar Permissões*): remova os grupos *Membros* e *Visitantes* do site e deixe só os *Proprietários* (TI). Os usuários do sistema **não** precisam de acesso direto: os arquivos entram e saem só pelo sistema, que confere o perfil de cada pessoa.
4. As pastas (`AAAA/MM - Mês/…`, `_Entrada`, `_Backups`, `_Testes`) são criadas pelo próprio sistema no passo 5.4.

Se preferir outro nome para a biblioteca, informe-o na variável `GRAPH_LIBRARY` (o padrão é `Sistema Financeiro`). Se a biblioteca não existir, o sistema **não** usa a biblioteca padrão: o *Testar acesso* responde `biblioteca_nao_encontrada`.

### 5.2 Permitir o aplicativo só neste site

1. No registro do aplicativo › **Permissões de API › Adicionar › Microsoft Graph › Permissões de aplicativo** › `Sites.Selected` › **Conceder consentimento do administrador**.
2. Conceda acesso **somente** ao site FINANCEIRO. Exemplo com PnP PowerShell (executado por um administrador do SharePoint):
   ```powershell
   Connect-PnPOnline -Url https://embrascabr.sharepoint.com/sites/FINANCEIRO -Interactive -ClientId <app de administração PnP>
   Grant-PnPAzureADAppSitePermission -AppId <ENTRA_CLIENT_ID> -DisplayName "Embrasca Financeiro" -Site https://embrascabr.sharepoint.com/sites/FINANCEIRO -Permissions Write
   ```
   Para o botão **Criar colunas de metadados** funcionar, eleve para `Manage` (`Set-PnPAzureADAppSitePermission ... -Permissions Manage`); se as colunas foram criadas à mão (5.1), mantenha `Write`.

`Sites.Selected` vale para o site inteiro; quem limita o sistema à biblioteca `Sistema Financeiro` é o próprio código (ele só procura essa biblioteca). As pastas 01_…10_ continuam sem nenhuma alteração feita pelo sistema.

### 5.3 ID do site

No Graph Explorer, logado como administrador:
`GET https://graph.microsoft.com/v1.0/sites/embrascabr.sharepoint.com:/sites/FINANCEIRO?$select=id` → `GRAPH_SITE_ID`.

### 5.4 Conferir pelo sistema

Na tela **Administração › Integrações** (perfil TI): **Testar acesso** e depois **Recriar estrutura de pastas do ano**. O cartão do SharePoint mostra a biblioteca em uso.

Nenhum link de compartilhamento é criado; os arquivos só são baixados pela rota protegida do sistema.

## 6. Envio de e-mail de alertas (Fase 3)

Se os alertas por e-mail usarem o Graph (`Mail.Send`, permissão de aplicativo), **restrinja** a permissão a uma única caixa de envio (Application Access Policy ou RBAC for Applications no Exchange Online). Detalhes em `docs/SEGURANCA.md`.
