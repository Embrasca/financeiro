<#
.SYNOPSIS
  Verifica, SOMENTE LEITURA, a configuração do Entra ID e do SharePoint para o
  Embrasca Financeiro (docs/ENTRA-ID.md). Não altera nada e não exibe segredos.

.EXAMPLE
  ./verificar-entra.ps1 -ClientId <id do app> `
    -RedirectUris 'https://financeiro.embrasca.com.br/auth/callback' `
    -GrupoFinanceiro <id> -GrupoAprovadores <id> -GrupoContador <id> -GrupoTI <id> `
    -SiteUrl 'embrascabr.sharepoint.com:/sites/FINANCEIRO'
#>
param(
  [Parameter(Mandatory)] [string] $ClientId,
  [Parameter(Mandatory)] [string[]] $RedirectUris,
  [Parameter(Mandatory)] [string] $GrupoFinanceiro,
  [Parameter(Mandatory)] [string] $GrupoAprovadores,
  [Parameter(Mandatory)] [string] $GrupoContador,
  [Parameter(Mandatory)] [string] $GrupoTI,
  [string] $SiteUrl = 'embrascabr.sharepoint.com:/sites/FINANCEIRO',
  [switch] $SemSharePoint
)

$ErrorActionPreference = 'Stop'
$script:falhas = 0; $script:avisos = 0
function Ok($m)    { Write-Host "[OK]    $m" -ForegroundColor Green }
function Aviso($m) { $script:avisos++; Write-Host "[AVISO] $m" -ForegroundColor Yellow }
function Falha($m) { $script:falhas++; Write-Host "[FALHA] $m" -ForegroundColor Red }
function Secao($m) { Write-Host "`n=== $m ===" -ForegroundColor Cyan }
function G($uri)   { Invoke-MgGraphRequest -Method GET -Uri "https://graph.microsoft.com/$uri" -OutputType PSObject }

if (-not (Get-Module -ListAvailable Microsoft.Graph.Authentication)) {
  Write-Host "Instale antes: Install-Module Microsoft.Graph.Authentication -Scope CurrentUser"; exit 2
}
# Somente leitura. Sites.FullControl.All é exigido pelo Graph apenas para LER as permissões do site.
$escopos = @('Application.Read.All', 'Group.Read.All', 'Policy.Read.All')
if (-not $SemSharePoint) { $escopos += 'Sites.FullControl.All' }
Connect-MgGraph -Scopes $escopos -NoWelcome
$GRAPH_APP = '00000003-0000-0000-c000-000000000000'
$grupos = [ordered]@{ Financeiro = $GrupoFinanceiro; Aprovadores = $GrupoAprovadores; Contador = $GrupoContador; TI = $GrupoTI }

# ---------------------------------------------------------------- 1. Registro
Secao '1. Registro do aplicativo'
$app = (G "v1.0/applications?`$filter=appId eq '$ClientId'").value | Select-Object -First 1
if (-not $app) { Falha "Nenhum registro com appId $ClientId."; Disconnect-MgGraph | Out-Null; exit 1 }
Ok "Registro encontrado: '$($app.displayName)'"

if ($app.signInAudience -eq 'AzureADMyOrg') { Ok 'Locatário único' } else { Falha "signInAudience = $($app.signInAudience) (esperado AzureADMyOrg)" }

$uris = @($app.web.redirectUris)
foreach ($u in $RedirectUris) { if ($uris -contains $u) { Ok "Redirect presente: $u" } else { Falha "Redirect ausente (plataforma Web): $u" } }
foreach ($u in $uris) {
  if ($RedirectUris -notcontains $u) {
    if ($u -like 'http://localhost*') { Aviso "Redirect localhost no registro: aceitável só no app de TESTES ($u)" }
    else { Aviso "Redirect extra não esperado: $u" }
  }
}
if (@($app.spa.redirectUris).Count -gt 0 -or @($app.publicClient.redirectUris).Count -gt 0) {
  Aviso 'Há redirects em SPA/cliente público; o sistema usa somente a plataforma Web.'
}
if ($app.web.implicitGrantSettings.enableIdTokenIssuance -or $app.web.implicitGrantSettings.enableAccessTokenIssuance) {
  Falha 'Fluxo implícito (tokens de ID/acesso) está ligado: desligue.'
} else { Ok 'Fluxo implícito desligado' }

if ($app.groupMembershipClaims -eq 'ApplicationGroup') { Ok 'Claim de grupos: somente grupos atribuídos ao aplicativo' }
else { Falha "groupMembershipClaims = '$($app.groupMembershipClaims)' (esperado ApplicationGroup)" }

$idClaims = @($app.optionalClaims.idToken)
if ($idClaims.name -contains 'email') { Ok 'Claim opcional email no ID token' } else { Aviso "Claim opcional 'email' ausente no ID token" }
$gc = $idClaims | Where-Object name -eq 'groups'
if ($gc -and (@($gc.additionalProperties) | Where-Object { $_ -in 'sam_account_name', 'cloud_displayname', 'dns_domain_and_sam_account_name', 'netbios_domain_and_sam_account_name' })) {
  Falha 'Claim groups emitindo NOMES; deve emitir o ID do grupo.'
} else { Ok 'Claim groups emitindo IDs' }

$agora = Get-Date
$segredos = @($app.passwordCredentials)
if ($segredos.Count -eq 0) { Falha 'Nenhum segredo de cliente.' }
if ($segredos.Count -gt 1) { Aviso "$($segredos.Count) segredos ativos: apague os antigos." }
foreach ($s in $segredos) {
  $fim = [datetime]$s.endDateTime; $ini = [datetime]$s.startDateTime
  $rot = if ($s.displayName) { $s.displayName } else { "(sem descrição, termina em $($s.hint))" }
  if ($fim -lt $agora) { Falha "Segredo '$rot' VENCIDO em $($fim.ToString('dd/MM/yyyy'))" }
  elseif (($fim - $agora).TotalDays -lt 30) { Aviso "Segredo '$rot' vence em $($fim.ToString('dd/MM/yyyy'))" }
  else { Ok "Segredo '$rot' válido até $($fim.ToString('dd/MM/yyyy'))" }
  if (($fim - $ini).TotalDays -gt 366) { Aviso "Segredo '$rot' com validade acima de 12 meses" }
}

$graphSp = (G "v1.0/servicePrincipals?`$filter=appId eq '$GRAPH_APP'").value | Select-Object -First 1
$papeis = @{}; foreach ($r in $graphSp.appRoles) { $papeis[$r.id] = $r.value }
$escoposGraph = @{}; foreach ($o in $graphSp.oauth2PermissionScopes) { $escoposGraph[$o.id] = $o.value }
$sitesSelected = ($graphSp.appRoles | Where-Object value -eq 'Sites.Selected').id

foreach ($rra in @($app.requiredResourceAccess)) {
  foreach ($ra in @($rra.resourceAccess)) {
    if ($rra.resourceAppId -eq $GRAPH_APP -and $ra.type -eq 'Role') {
      if ($ra.id -eq $sitesSelected) { Ok 'Permissão de aplicativo solicitada: Sites.Selected' }
      else { Falha "Permissão de APLICATIVO extra solicitada: $($papeis[$ra.id]) (remova)" }
    } elseif ($rra.resourceAppId -eq $GRAPH_APP -and $ra.type -eq 'Scope') {
      $n = $escoposGraph[$ra.id]
      if ($n -in 'openid', 'profile', 'email', 'User.Read', 'offline_access') { Ok "Permissão delegada: $n" }
      else { Aviso "Permissão delegada não usada pelo sistema: $n" }
    } else { Falha "Permissão de outra API ($($rra.resourceAppId)) não usada pelo sistema" }
  }
}
if (-not (@($app.requiredResourceAccess.resourceAccess) | Where-Object id -eq $sitesSelected)) { Falha 'Sites.Selected não foi solicitada.' }

# ------------------------------------------------- 2. Aplicativo empresarial
Secao '2. Aplicativo empresarial e atribuição'
$sp = (G "v1.0/servicePrincipals?`$filter=appId eq '$ClientId'").value | Select-Object -First 1
if (-not $sp) { Falha 'Aplicativo empresarial (service principal) não existe.' }
else {
  if ($sp.appRoleAssignmentRequired) { Ok 'Atribuição obrigatória = Sim' } else { Falha 'Atribuição obrigatória = Não (qualquer pessoa do tenant conseguiria logar)' }

  $atrib = @((G "v1.0/servicePrincipals/$($sp.id)/appRoleAssignedTo?`$top=999").value)
  foreach ($k in $grupos.Keys) {
    if ($atrib | Where-Object { $_.principalId -eq $grupos[$k] }) { Ok "Grupo $k atribuído ao aplicativo" } else { Falha "Grupo $k NÃO atribuído ao aplicativo" }
  }
  $usuarios = @($atrib | Where-Object principalType -eq 'User')
  if ($usuarios.Count -gt 0) { Aviso "$($usuarios.Count) usuário(s) atribuído(s) diretamente (use só os grupos)" }
  $outros = @($atrib | Where-Object { $_.principalType -eq 'Group' -and $_.principalId -notin $grupos.Values })
  foreach ($o in $outros) { Aviso "Grupo extra atribuído: $($o.principalDisplayName)" }

  $concedidos = @((G "v1.0/servicePrincipals/$($sp.id)/appRoleAssignments").value)
  foreach ($c in $concedidos) {
    if ($c.resourceId -eq $graphSp.id -and $c.appRoleId -eq $sitesSelected) { Ok 'Consentimento do administrador concedido: Sites.Selected' }
    else { Falha "Permissão de aplicativo CONCEDIDA extra: $($c.resourceDisplayName) / $($papeis[$c.appRoleId])" }
  }
  if (-not ($concedidos | Where-Object { $_.appRoleId -eq $sitesSelected })) { Falha 'Consentimento do administrador para Sites.Selected NÃO concedido.' }
}

# ---------------------------------------------------------------- 3. Grupos
Secao '3. Grupos'
$ids = @($GrupoFinanceiro, $GrupoAprovadores, $GrupoContador, $GrupoTI)
if (($ids | Select-Object -Unique).Count -ne 4) { Falha 'Os quatro IDs de grupo precisam ser diferentes.' }
foreach ($k in $grupos.Keys) {
  try {
    $g = G "v1.0/groups/$($grupos[$k])?`$select=id,displayName,securityEnabled"
    $m = @((G "v1.0/groups/$($grupos[$k])/members?`$select=id&`$top=999").value).Count
    if ($g.securityEnabled) { Ok "$k = '$($g.displayName)' (segurança, $m membro(s))" } else { Aviso "$k = '$($g.displayName)' não é grupo de segurança" }
    if ($m -eq 0) { Aviso "Grupo $k sem membros" }
  } catch { Falha "Grupo $k ($($grupos[$k])) não encontrado" }
}

# ----------------------------------------------------- 4. Acesso Condicional
Secao '4. Acesso Condicional (segundo fator)'
$pols = @((G 'v1.0/identity/conditionalAccess/policies').value)
$aplicaveis = $pols | Where-Object {
  ($_.conditions.applications.includeApplications -contains $ClientId -or $_.conditions.applications.includeApplications -contains 'All') -and
  ($_.conditions.applications.excludeApplications -notcontains $ClientId)
}
$mfa = $aplicaveis | Where-Object { $_.grantControls.builtInControls -contains 'mfa' -or $_.grantControls.authenticationStrength }
$ativas = @($mfa | Where-Object state -eq 'enabled')
if ($ativas.Count -gt 0) {
  foreach ($p in $ativas) {
    Ok "Política ativa exige MFA: '$($p.displayName)'"
    $u = $p.conditions.users
    if ($u.includeUsers -contains 'All') { Ok '  cobre todos os usuários (inclui convidados)' }
    elseif ($u.includeGuestsOrExternalUsers) { Ok '  cobre convidados' } else { Aviso '  não cobre todos os usuários: confira se os 4 grupos e os convidados estão incluídos' }
    $exc = @($u.excludeUsers).Count + @($u.excludeGroups).Count
    if ($exc -gt 2) { Aviso "  $exc exclusões: deixe só as contas de emergência" }
    if ($p.sessionControls.signInFrequency.isEnabled) { Ok "  frequência de entrada: $($p.sessionControls.signInFrequency.value) $($p.sessionControls.signInFrequency.type)" }
    else { Aviso '  sem frequência de entrada (recomendado: 10 horas)' }
  }
} else {
  $so = @($mfa | Where-Object state -eq 'enabledForReportingButNotEnforced')
  if ($so.Count -gt 0) { Falha "Política de MFA em modo SOMENTE RELATÓRIO: '$($so[0].displayName)' (não está bloqueando)" }
  else { Falha 'Nenhuma política ativa exige MFA para este aplicativo.' }
}

# --------------------------------------------------------------- 5. SharePoint
Secao '5. SharePoint (Sites.Selected)'
if ($SemSharePoint) { Aviso 'Verificação do SharePoint pulada (-SemSharePoint).' }
else {
  try {
    $site = G "v1.0/sites/$SiteUrl`?`$select=id,displayName,webUrl"
    Ok "Site: '$($site.displayName)' - GRAPH_SITE_ID = $($site.id)"
    $perms = @((G "v1.0/sites/$($site.id)/permissions").value)
    $doApp = $perms | Where-Object { $_.grantedToIdentitiesV2.application.id -contains $ClientId -or $_.grantedToIdentities.application.id -contains $ClientId }
    if (-not $doApp) { Falha 'O aplicativo NÃO tem permissão concedida neste site.' }
    foreach ($p in $doApp) {
      $r = (G "v1.0/sites/$($site.id)/permissions/$($p.id)").roles
      if ($r -contains 'fullcontrol' -or $r -contains 'owner') { Falha "Permissão excessiva no site: $($r -join ', ')" }
      elseif ($r -contains 'write' -or $r -contains 'manage') { Ok "Permissão no site: $($r -join ', ')" }
      else { Falha "Permissão insuficiente no site: $($r -join ', ') (precisa de write)" }
    }
  } catch { Falha "Não foi possível ler o site ($SiteUrl): $($_.Exception.Message)" }
}

Secao 'Resumo'
Write-Host "Falhas: $script:falhas   Avisos: $script:avisos"
Disconnect-MgGraph | Out-Null
if ($script:falhas -gt 0) { exit 1 }
