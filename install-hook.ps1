# Claude Reviewer - Instala hook pre-commit em um repositorio git
# Uso: .\install-hook.ps1 [caminho-do-repo]
# Se nao passar caminho, instala no diretorio atual.

$ReviewerDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$HookSource  = Join-Path $ReviewerDir "hooks\pre-commit"

$TargetRepo = if ($args[0]) { $args[0] } else { (Get-Location).Path }
$HooksDir   = Join-Path $TargetRepo ".git\hooks"

if (-not (Test-Path (Join-Path $TargetRepo ".git"))) {
    Write-Host "[!] Nao e um repositorio git: $TargetRepo"
    exit 1
}

# Garante que ~/.claude-reviewer-path existe com o caminho correto
$ReviewerPathFile = Join-Path $env:USERPROFILE ".claude-reviewer-path"
$UnixPath = $ReviewerDir -replace '\\', '/'
if (-not (Test-Path $ReviewerPathFile)) {
    [System.IO.File]::WriteAllText($ReviewerPathFile, $UnixPath, [System.Text.UTF8Encoding]::new($false))
    Write-Host "[ok] Criado: $ReviewerPathFile"
} else {
    $existing = (Get-Content $ReviewerPathFile -Raw).Trim()
    if ($existing -ne $UnixPath) {
        Write-Host "[!] ~/.claude-reviewer-path ja existe com caminho diferente: $existing"
        Write-Host "[!] Mantenha o arquivo apontando para: $UnixPath"
    }
}

Copy-Item -Path $HookSource -Destination (Join-Path $HooksDir "pre-commit") -Force
Write-Host "[ok] Hook instalado em: $TargetRepo\.git\hooks\pre-commit"
