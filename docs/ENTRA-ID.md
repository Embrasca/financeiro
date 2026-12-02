# Configuração do Microsoft Entra ID e do SharePoint

Passo a passo para quem administra o Microsoft 365 da Embrasca. Ao final, você terá os valores das variáveis `ENTRA_*` e `GRAPH_SITE_ID` (veja `.dev.vars.example`). **Nenhum valor secreto vai para o repositório**: use `wrangler secret put` (ver `docs/OPERACAO.md`).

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

## 3. Grupos e atribuição

1. Crie (ou use) quatro grupos de segurança: **Financeiro**, **Aprovadores**, **Contador**, **TI**. Anote o **ID do objeto** de cada um → `ENTRA_GROUP_FINANCEIRO`, `ENTRA_GROUP_APROVADORES`, `ENTRA_GROUP_CONTADOR`, `ENTRA_GROUP_TI`.
2. **Aplicativos empresariais › Embrasca Financeiro › Propriedades**: *Atribuição obrigatória?* = **Sim**.
3. **Usuários e grupos › Adicionar atribuição**: atribua os quatro grupos. Convidados (B2B) entram pelos mesmos grupos.
4. No registro do aplicativo › **Configuração de token › Adicionar declaração de grupos**: marque **Grupos atribuídos ao aplicativo** e, em *ID*, **ID do grupo**. Isso evita o "excesso de grupos" e dispensa permissões extras (docs/DECISOES.md D05).
5. **Configuração de token › Adicionar declaração opcional › ID**: `email`.

Quem não está em nenhum dos quatro grupos é recusado (o sistema mostra "Sem acesso").

## 4. Segundo fator obrigatório (Acesso Condicional)

**Proteção › Acesso Condicional › Nova política**:
- Usuários: *Todos os usuários* (incluindo convidados), excluindo só as contas de emergência.
- Recursos de destino: o aplicativo **Embrasca Financeiro**.
- Conceder: **Exigir autenticação multifator** (de preferência, *Força da autenticação* resistente a phishing).
- Sessão: *Frequência de entrada* de 10 horas (alinhado ao limite da sessão do sistema).
- Ative a política (não deixe em "somente relatório").

O sistema também recusa o login se o token informar métodos de autenticação sem MFA (docs/DECISOES.md D06).

## 5. Permissão no SharePoint (Sites.Selected)

1. No registro do aplicativo › **Permissões de API › Adicionar › Microsoft Graph › Permissões de aplicativo** › `Sites.Selected` › **Conceder consentimento do administrador**.
2. Conceda acesso **somente** ao site Financeiro. Exemplo com PnP PowerShell (executado por um administrador do SharePoint):
   ```powershell
   Connect-PnPOnline -Url https://embrascabr.sharepoint.com/sites/FINANCEIRO -Interactive -ClientId <app de administração PnP>
   Grant-PnPAzureADAppSitePermission -AppId <ENTRA_CLIENT_ID> -DisplayName "Embrasca Financeiro" -Site https://embrascabr.sharepoint.com/sites/FINANCEIRO -Permissions Write
   ```
   Para o botão **Criar colunas de metadados** funcionar, eleve para `Manage` (`Set-PnPAzureADAppSitePermission ... -Permissions Manage`) **ou** crie manualmente na biblioteca as colunas de texto `NumeroTitulo`, `TipoDocumento`, `Valor`, `Competencia`, `CNPJ` e `Situacao` e mantenha `Write`.
3. Descubra o ID do site (Graph Explorer, logado como administrador):
   `GET https://graph.microsoft.com/v1.0/sites/embrascabr.sharepoint.com:/sites/FINANCEIRO?$select=id` → `GRAPH_SITE_ID`.
4. Na tela **Admin › Integrações** do sistema (perfil TI): **Testar acesso** e depois **Recriar estrutura de pastas do ano**.

Nenhum link de compartilhamento é criado; os arquivos só são baixados pela rota protegida do sistema.

## 6. Verificação automática

Rode no PowerShell 7 (somente leitura; o login abre na janela da Microsoft) e envie a saída ao responsável técnico:

```powershell
./scripts/verificar-entra.ps1 -ClientId <id do app> -RedirectUris 'https://financeiro.embrasca.com.br/auth/callback' -GrupoFinanceiro <id> -GrupoAprovadores <id> -GrupoContador <id> -GrupoTI <id>
```

## 7. Envio de e-mail de alertas (Fase 3)

Se os alertas por e-mail usarem o Graph (`Mail.Send`, permissão de aplicativo), **restrinja** a permissão a uma única caixa de envio (Application Access Policy ou RBAC for Applications no Exchange Online). Detalhes em `docs/SEGURANCA.md`.
