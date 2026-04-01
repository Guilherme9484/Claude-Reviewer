# Claude Reviewer - Setup (Windows)

$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$HooksDir = Join-Path $ScriptDir "hooks"

Write-Host ""
Write-Host "============================================"
Write-Host "  Claude Reviewer - Setup"
Write-Host "============================================"
Write-Host ""

# 1. Verifica Node.js
$nodeExists = Get-Command node -ErrorAction SilentlyContinue
if (-not $nodeExists) {
    Write-Host "[!] Node.js nao encontrado."
    Write-Host "    Baixando pagina de instalacao..."
    Start-Process "https://nodejs.org/"
    Write-Host ""
    Write-Host "    Instale o Node.js e rode este setup novamente."
    exit 1
}
Write-Host "[ok] Node.js encontrado: $(node --version)"

# 2. Verifica Git
$gitExists = Get-Command git -ErrorAction SilentlyContinue
if (-not $gitExists) {
    Write-Host "[!] Git nao encontrado."
    Write-Host "    Baixando pagina de instalacao..."
    Start-Process "https://git-scm.com/downloads/win"
    Write-Host ""
    Write-Host "    Instale o Git e rode este setup novamente."
    exit 1
}
Write-Host "[ok] Git encontrado: $(git --version)"

# 3. Garante que o diretorio global do npm esta no PATH da sessao
$NpmPrefix = (npm config get prefix 2>$null)
if ($NpmPrefix -and ($env:Path -notlike "*$NpmPrefix*")) {
    $env:Path = "$env:Path;$NpmPrefix"
    Write-Host "[i] Adicionado ao PATH da sessao: $NpmPrefix"
}

# 4. Instala dependencias do projeto
Write-Host ""
Write-Host "Instalando dependencias do projeto..."
npm install
npm run build

# 5. Verifica/instala Claude Code CLI
$claudeExists = Get-Command claude -ErrorAction SilentlyContinue
if (-not $claudeExists) {
    Write-Host ""
    Write-Host "[i] Claude Code CLI nao encontrado. Instalando..."
    npm install -g @anthropic-ai/claude-code

    # Atualiza PATH da sessao com o prefix do npm (pode ter mudado)
    $NpmPrefix = (npm config get prefix 2>$null)
    if ($NpmPrefix -and ($env:Path -notlike "*$NpmPrefix*")) {
        $env:Path = "$env:Path;$NpmPrefix"
    }

    # Verifica se agora encontra o claude
    $claudeExists = Get-Command claude -ErrorAction SilentlyContinue
    if (-not $claudeExists) {
        # Tenta localizar diretamente o claude.cmd
        $claudeCmd = Join-Path $NpmPrefix "claude.cmd"
        if (Test-Path $claudeCmd) {
            Write-Host "[ok] Claude Code CLI instalado em: $claudeCmd"
            Write-Host ""
            Write-Host "[!] O diretorio do npm global nao esta no PATH do sistema."
            Write-Host "    Adicionando permanentemente..."
            $currentUserPath = [Environment]::GetEnvironmentVariable("Path", "User")
            if ($currentUserPath -notlike "*$NpmPrefix*") {
                [Environment]::SetEnvironmentVariable("Path", "$currentUserPath;$NpmPrefix", "User")
                Write-Host "[ok] Adicionado ao PATH do usuario: $NpmPrefix"
            }
        } else {
            Write-Host "[!] Falha ao instalar Claude Code CLI."
            Write-Host "    Tente manualmente:"
            Write-Host "      npm install -g @anthropic-ai/claude-code"
            Write-Host "    E adicione ao PATH:"
            Write-Host "      $NpmPrefix"
            exit 1
        }
    } else {
        Write-Host "[ok] Claude Code CLI instalado."
    }
} else {
    Write-Host "[ok] Claude Code CLI encontrado."
}

# 6. Verifica autenticacao do Claude
Write-Host ""
Write-Host "Verificando autenticacao do Claude..."
$authCheck = claude --version 2>&1
if ($LASTEXITCODE -ne 0) {
    Write-Host ""
    Write-Host "[!] Claude Code CLI precisa ser autenticado."
    Write-Host ""
    Write-Host "    Voce tem o plano Max (app desktop)?"
    Write-Host "    O Claude Code CLI usa a mesma conta do app."
    Write-Host ""
    Write-Host "    Para autenticar, rode:"
    Write-Host "      claude auth login"
    Write-Host ""
    Write-Host "    Isso vai abrir o navegador para login."
    Write-Host ""
    $doAuth = Read-Host "Deseja autenticar agora? (S/n)"
    if ($doAuth -ne "n" -and $doAuth -ne "N") {
        Write-Host ""
        Write-Host "Abrindo autenticacao..."
        claude auth login
        if ($LASTEXITCODE -ne 0) {
            Write-Host "[!] Autenticacao falhou. Rode 'claude auth login' depois."
        } else {
            Write-Host "[ok] Autenticado com sucesso."
        }
    } else {
        Write-Host "    Pulado. Rode 'claude auth login' antes do primeiro commit."
    }
} else {
    Write-Host "[ok] Claude CLI autenticado."
}

# 7. Verifica hooks path existente
$currentHooksPath = git config --global core.hooksPath 2>$null
if ($currentHooksPath -and $currentHooksPath -ne $HooksDir) {
    Write-Host ""
    Write-Host "[!] Ja existe um core.hooksPath: $currentHooksPath"
    $confirm = Read-Host "Deseja sobrescrever? (s/N)"
    if ($confirm -ne "s" -and $confirm -ne "S") {
        Write-Host "Setup cancelado."
        exit 0
    }
}

# 8. Configura hook global
git config --global core.hooksPath $HooksDir

# 9. Salva caminho do reviewer (sem BOM, com barras Unix para compatibilidade com Git Bash)
$UnixPath = $ScriptDir -replace '\\', '/'
[System.IO.File]::WriteAllText("$env:USERPROFILE\.claude-reviewer-path", $UnixPath, [System.Text.UTF8Encoding]::new($false))

Write-Host ""
Write-Host "============================================"
Write-Host "  Setup completo!"
Write-Host "============================================"
Write-Host ""
Write-Host "  Todo git commit agora passa pelo Claude Review."
Write-Host "  Resultados: terminal + HTML no navegador"
Write-Host "  Analises salvas em: analise/"
Write-Host ""
Write-Host "  Bypass emergencia: git commit --no-verify"
Write-Host "  Desinstalar:       .\uninstall.ps1"
Write-Host ""
