# Claude Reviewer — Guia de Implementação

## Decisões tomadas

- **Distribuição:** Repositório privado no GitHub — cada dev clona uma vez
- **Hook global:** `git config --global core.hooksPath` — um setup cobre todos os repos
- **Executor:** Claude Code CLI (`claude -p`) na máquina do dev
- **Apresentação:** Terminal (imediato) + GitHub Commit Comment (rastreável)
- **Bloqueio:** Apenas erros de severidade `error` bloqueiam o push
- **Custo adicional:** Zero — usa o plano existente de cada dev
- **Equipe:** 6 devs — setup manual simples, sem necessidade de npm registry

---

## Visão do fluxo final

```
Dev → git push (em QUALQUER repositório)
  → core.hooksPath aponta para ~/claude-reviewer/hooks/
    → pre-push detecta owner/repo via git remote
      → Pega o diff dos commits novos
        → Pipe para claude -p
          → Claude retorna JSON com os problemas
            → Exibe no terminal (imediato)
              → Posta como Commit Comment no GitHub (rastreável)
                → Se tem [error]: bloqueia o push
                → Se só [warning] ou limpo: push segue
```

---

## Estrutura do repositório

```
claude-reviewer/
├── setup.sh                ← script de instalação (dev roda uma vez)
├── setup.ps1               ← versão Windows do setup
├── uninstall.sh            ← desativa o reviewer
├── uninstall.ps1           ← versão Windows do uninstall
├── hooks/
│   └── pre-push            ← hook global que dispara o review
├── prompts/
│   └── review.md           ← prompt do Claude (editável sem mexer no código)
├── src/
│   ├── claude-review.ts    ← lógica principal
│   ├── github.ts           ← posta Commit Comment via API
│   └── terminal.ts         ← formatação colorida no terminal
├── package.json
├── tsconfig.json
├── .env.example            ← modelo de variáveis
└── README.md
```

---

## Passo a passo da implementação

### 1. package.json

```json
{
  "name": "claude-reviewer",
  "version": "1.0.0",
  "private": true,
  "description": "Code review automático com Claude Code CLI via git hook global",
  "scripts": {
    "build": "tsc",
    "setup": "bash setup.sh",
    "uninstall": "bash uninstall.sh"
  },
  "devDependencies": {
    "typescript": "^5.4.0",
    "ts-node": "^10.9.0",
    "@types/node": "^20.0.0"
  }
}
```

---

### 2. setup.sh — instalação (Linux/Mac)

```bash
#!/bin/bash
set -e

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
HOOKS_DIR="$SCRIPT_DIR/hooks"

echo ""
echo "══════════════════════════════════════════════"
echo "  Claude Reviewer — Setup"
echo "══════════════════════════════════════════════"
echo ""

# 1. Instala dependências
echo "📦 Instalando dependências..."
npm install
npm run build

# 2. Verifica se o Claude CLI está disponível
if ! command -v claude &> /dev/null; then
  echo ""
  echo "⚠ Claude Code CLI não encontrado."
  echo "  Instale com: npm install -g @anthropic-ai/claude-code"
  echo "  Depois rode este setup novamente."
  exit 1
fi

# 3. Verifica se já existe um core.hooksPath configurado
CURRENT_HOOKS_PATH=$(git config --global core.hooksPath 2>/dev/null || echo "")
if [ -n "$CURRENT_HOOKS_PATH" ] && [ "$CURRENT_HOOKS_PATH" != "$HOOKS_DIR" ]; then
  echo ""
  echo "⚠ Já existe um core.hooksPath configurado:"
  echo "  Atual: $CURRENT_HOOKS_PATH"
  echo "  Novo:  $HOOKS_DIR"
  echo ""
  read -p "Deseja sobrescrever? (s/N) " -n 1 -r
  echo ""
  if [[ ! $REPLY =~ ^[Ss]$ ]]; then
    echo "Setup cancelado."
    exit 0
  fi
fi

# 4. Configura o hook global
git config --global core.hooksPath "$HOOKS_DIR"
chmod +x "$HOOKS_DIR/pre-push"

# 5. Configura variáveis de ambiente se não existirem
echo ""
if [ -z "$GITHUB_TOKEN" ]; then
  echo "🔑 GITHUB_TOKEN não encontrado no ambiente."
  echo ""
  echo "  Para gerar:"
  echo "  1. GitHub → Settings → Developer Settings → Personal Access Tokens"
  echo "  2. Fine-grained token com permissões:"
  echo "     - Contents: Read"
  echo "     - Commit statuses: Write"
  echo ""
  read -p "Cole seu GITHUB_TOKEN aqui (ou Enter para pular): " TOKEN_INPUT
  if [ -n "$TOKEN_INPUT" ]; then
    SHELL_RC="$HOME/.$(basename $SHELL)rc"
    echo "export GITHUB_TOKEN=\"$TOKEN_INPUT\"" >> "$SHELL_RC"
    echo "  ✓ Token adicionado em $SHELL_RC"
    export GITHUB_TOKEN="$TOKEN_INPUT"
  else
    echo "  ⚠ Sem token, os reviews não serão postados no GitHub."
    echo "    Configure depois: export GITHUB_TOKEN=\"ghp_...\""
  fi
fi

# 6. Salva o caminho do reviewer para o hook encontrar
echo "$SCRIPT_DIR" > "$HOME/.claude-reviewer-path"

echo ""
echo "══════════════════════════════════════════════"
echo "  ✓ Setup completo!"
echo ""
echo "  Hook global ativo em: $HOOKS_DIR"
echo "  Todo git push agora passa pelo Claude Review."
echo ""
echo "  Para desativar temporariamente:"
echo "    git push --no-verify"
echo ""
echo "  Para desinstalar:"
echo "    ./uninstall.sh"
echo "══════════════════════════════════════════════"
echo ""
```

---

### 3. setup.ps1 — instalação (Windows)

```powershell
# Claude Reviewer — Setup (Windows)

$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$HooksDir = Join-Path $ScriptDir "hooks"

Write-Host ""
Write-Host "══════════════════════════════════════════════"
Write-Host "  Claude Reviewer — Setup"
Write-Host "══════════════════════════════════════════════"
Write-Host ""

# 1. Instala dependências
Write-Host "📦 Instalando dependências..."
npm install
npm run build

# 2. Verifica Claude CLI
$claudeExists = Get-Command claude -ErrorAction SilentlyContinue
if (-not $claudeExists) {
    Write-Host ""
    Write-Host "⚠ Claude Code CLI não encontrado."
    Write-Host "  Instale com: npm install -g @anthropic-ai/claude-code"
    exit 1
}

# 3. Verifica hooks path existente
$currentHooksPath = git config --global core.hooksPath 2>$null
if ($currentHooksPath -and $currentHooksPath -ne $HooksDir) {
    Write-Host "⚠ Já existe um core.hooksPath: $currentHooksPath"
    $confirm = Read-Host "Deseja sobrescrever? (s/N)"
    if ($confirm -ne "s" -and $confirm -ne "S") {
        Write-Host "Setup cancelado."
        exit 0
    }
}

# 4. Configura hook global
git config --global core.hooksPath $HooksDir

# 5. Token
if (-not $env:GITHUB_TOKEN) {
    Write-Host ""
    Write-Host "🔑 GITHUB_TOKEN não encontrado."
    $token = Read-Host "Cole seu GITHUB_TOKEN (ou Enter para pular)"
    if ($token) {
        [System.Environment]::SetEnvironmentVariable("GITHUB_TOKEN", $token, "User")
        Write-Host "  ✓ Token salvo nas variáveis de ambiente do usuário."
    }
}

# 6. Salva caminho do reviewer
$ScriptDir | Out-File -FilePath "$env:USERPROFILE\.claude-reviewer-path" -Encoding UTF8

Write-Host ""
Write-Host "══════════════════════════════════════════════"
Write-Host "  ✓ Setup completo!"
Write-Host "  Todo git push agora passa pelo Claude Review."
Write-Host "══════════════════════════════════════════════"
```

---

### 4. uninstall.sh

```bash
#!/bin/bash

echo ""
echo "Desinstalando Claude Reviewer..."

git config --global --unset core.hooksPath 2>/dev/null
rm -f "$HOME/.claude-reviewer-path"

echo "✓ Hook global removido."
echo "  Os git hooks voltaram ao comportamento padrão (.git/hooks/)."
echo ""
```

---

### 5. uninstall.ps1

```powershell
Write-Host "Desinstalando Claude Reviewer..."

git config --global --unset core.hooksPath 2>$null
Remove-Item "$env:USERPROFILE\.claude-reviewer-path" -ErrorAction SilentlyContinue

Write-Host "✓ Hook global removido."
```

---

### 6. hooks/pre-push — o hook global

```bash
#!/bin/bash

# ─── Claude Reviewer — Hook Global pre-push ─────────────────────────────────
# Este hook é chamado automaticamente em todo git push.
# Ele detecta o repo atual via git remote e dispara o review.

# Localiza o diretório do reviewer
REVIEWER_PATH_FILE="$HOME/.claude-reviewer-path"
if [ ! -f "$REVIEWER_PATH_FILE" ]; then
  # Fallback: tenta encontrar relativo ao hook
  REVIEWER_DIR="$(cd "$(dirname "$0")/.." && pwd)"
else
  REVIEWER_DIR="$(cat "$REVIEWER_PATH_FILE" | tr -d '\n\r')"
fi

# Verifica se o reviewer existe
if [ ! -f "$REVIEWER_DIR/dist/claude-review.js" ]; then
  echo "⚠ Claude Reviewer: build não encontrado. Rode 'npm run build' em $REVIEWER_DIR"
  exit 0  # Nunca bloqueia por falha do reviewer
fi

# Detecta owner e repo do remote atual
REMOTE_URL=$(git remote get-url origin 2>/dev/null || echo "")
if [ -z "$REMOTE_URL" ]; then
  exit 0  # Sem remote, nada a fazer
fi

# Extrai owner/repo de URLs SSH ou HTTPS
# git@github.com:owner/repo.git → owner/repo
# https://github.com/owner/repo.git → owner/repo
OWNER_REPO=$(echo "$REMOTE_URL" | sed -E 's|.*github\.com[:/]||' | sed 's|\.git$||')
GITHUB_OWNER=$(echo "$OWNER_REPO" | cut -d'/' -f1)
GITHUB_REPO=$(echo "$OWNER_REPO" | cut -d'/' -f2)

# Exporta para o script principal
export GITHUB_OWNER
export GITHUB_REPO

# Repassa o stdin (refs do push) para o script
exec node "$REVIEWER_DIR/dist/claude-review.js"
```

---

### 7. prompts/review.md — prompt do Claude (arquivo separado)

O prompt fica num arquivo `.md` independente. Isso permite editar as instruções do review sem tocar no código TypeScript. Basta alterar o arquivo e o próximo push já usa o prompt atualizado — sem precisar rebuildar.

O placeholder `{{DIFF}}` é substituído pelo diff real em runtime.

```markdown
Você é um code reviewer sênior. Analise o diff abaixo e retorne SOMENTE um JSON válido com os problemas encontrados.

## Regras

- Analise SOMENTE o que foi alterado no diff (linhas com + ou -)
- Não comente sobre código que não foi modificado
- Classifique cada problema:
  - **error**: quebra o sistema, bug crítico, vulnerabilidade de segurança
  - **warning**: problema real mas não crítico (performance, má prática, código confuso)
  - **suggestion**: melhoria de qualidade (naming, organização, legibilidade)
- Seja objetivo, sem elogios
- Se não encontrar problemas, retorne "problemas": []
- "aprovado" deve ser false APENAS se houver pelo menos um "error"

## Formato de retorno

Retorne JSON puro, sem markdown, sem backticks, sem explicação adicional:

{
  "resumo": "uma linha descrevendo o que o commit faz",
  "problemas": [
    {
      "arquivo": "src/auth.ts",
      "linha": 42,
      "tipo": "error",
      "descricao": "descrição clara do problema",
      "sugestao": "como corrigir"
    }
  ],
  "aprovado": true
}

## Diff para análise

---
{{DIFF}}
---
```

---

### 8. src/claude-review.ts — lógica principal

```typescript
import { execSync, spawnSync } from 'child_process'
import https from 'https'
import { readFileSync, existsSync } from 'fs'
import path from 'path'

// ─── Configuração ────────────────────────────────────────────────────────────

const GITHUB_TOKEN = process.env.GITHUB_TOKEN || ''
const GITHUB_OWNER = process.env.GITHUB_OWNER || ''
const GITHUB_REPO  = process.env.GITHUB_REPO || ''

// Caminho do prompt — relativo à raiz do projeto
const REVIEWER_DIR  = path.resolve(__dirname, '..')
const PROMPT_FILE   = path.join(REVIEWER_DIR, 'prompts', 'review.md')

// ─── Tipos ───────────────────────────────────────────────────────────────────

interface Problema {
  arquivo: string
  linha:   number
  tipo:    'error' | 'warning' | 'suggestion'
  descricao: string
  sugestao:  string
}

interface ReviewResult {
  resumo:    string
  problemas: Problema[]
  aprovado:  boolean
}

// ─── 1. Pega os commits que serão enviados ───────────────────────────────────

function getNewCommits(): string[] {
  // pre-push recebe via stdin: <local-ref> <local-sha> <remote-ref> <remote-sha>
  let stdinData = ''
  try {
    stdinData = readFileSync('/dev/stdin', 'utf-8')
  } catch {
    // Windows ou stdin indisponível
    return []
  }

  const lines = stdinData.trim().split('\n').filter(Boolean)
  const commits: string[] = []

  for (const line of lines) {
    const parts = line.split(' ')
    if (parts.length < 4) continue

    const localSha  = parts[1]
    const remoteSha = parts[3]

    // SHA de zeros = branch nova no remote
    const base = remoteSha === '0000000000000000000000000000000000000000'
      ? `${localSha}~5`  // Últimos 5 commits em branch nova (limite seguro)
      : remoteSha

    try {
      const log = execSync(
        `git log ${base}..${localSha} --pretty=format:"%H"`,
        { encoding: 'utf-8' }
      )
      commits.push(...log.trim().split('\n').filter(Boolean))
    } catch {
      // Se falhar (ex: branch com menos de 5 commits), pega só o HEAD
      commits.push(localSha)
    }
  }

  return [...new Set(commits)] // Remove duplicatas
}

// ─── 2. Busca o diff ─────────────────────────────────────────────────────────

function getDiff(sha: string): string {
  const IGNORED_PATTERNS = [
    'package-lock.json',
    'yarn.lock',
    'pnpm-lock.yaml',
    '.png', '.jpg', '.jpeg', '.gif', '.svg', '.ico', '.pdf',
    'dist/', 'build/', 'node_modules/',
    '.min.js', '.min.css',
  ]

  const diff = execSync(`git show ${sha} --unified=5`, { encoding: 'utf-8' })

  const lines = diff.split('\n')
  const filtered = lines.filter(line => {
    if (!line.startsWith('diff --git')) return true
    return !IGNORED_PATTERNS.some(p => line.includes(p))
  })

  const MAX_LINES = 800
  if (filtered.length > MAX_LINES) {
    return filtered.slice(0, MAX_LINES).join('\n') + '\n\n[diff truncado — muito grande]'
  }

  return filtered.join('\n')
}

// ─── 3. Carrega o prompt e chama o Claude Code CLI ──────────────────────────

function loadPrompt(diff: string): string {
  if (!existsSync(PROMPT_FILE)) {
    throw new Error(`Arquivo de prompt não encontrado: ${PROMPT_FILE}`)
  }

  const template = readFileSync(PROMPT_FILE, 'utf-8')
  return template.replace('{{DIFF}}', diff)
}

function runClaudeReview(diff: string): ReviewResult {
  const prompt = loadPrompt(diff)

  const result = spawnSync('claude', ['-p', prompt], {
    encoding: 'utf-8',
    timeout: 90_000,
  })

  if (result.error) {
    throw new Error('Claude Code CLI não encontrado ou não está autenticado.')
  }

  try {
    return JSON.parse(result.stdout.trim()) as ReviewResult
  } catch {
    throw new Error(`Claude retornou resposta inválida:\n${result.stdout}`)
  }
}

// ─── 4. Exibe no terminal ────────────────────────────────────────────────────

const RESET  = '\x1b[0m'
const RED    = '\x1b[31m'
const YELLOW = '\x1b[33m'
const BLUE   = '\x1b[34m'
const GREEN  = '\x1b[32m'
const BOLD   = '\x1b[1m'
const DIM    = '\x1b[2m'

function printReview(sha: string, result: ReviewResult): void {
  const short = sha.slice(0, 7)

  console.log(`\n${BOLD}── Claude Review — ${short} ──────────────────────${RESET}`)
  console.log(`${DIM}${result.resumo}${RESET}\n`)

  if (result.problemas.length === 0) {
    console.log(`${GREEN}✓ Nenhum problema encontrado${RESET}`)
    return
  }

  for (const p of result.problemas) {
    const icon = p.tipo === 'error'
      ? `${RED}✗ [ERROR]`
      : p.tipo === 'warning'
        ? `${YELLOW}⚠ [WARN] `
        : `${BLUE}→ [HINT] `
    const local = `${p.arquivo}:${p.linha}`

    console.log(`${icon}${RESET} ${BOLD}${local}${RESET}`)
    console.log(`  ${p.descricao}`)
    console.log(`  ${DIM}Sugestão: ${p.sugestao}${RESET}\n`)
  }

  if (!result.aprovado) {
    console.log(`${RED}${BOLD}✗ Push bloqueado — corrija os erros acima e tente novamente.${RESET}\n`)
  } else {
    console.log(`${YELLOW}⚠ Push liberado com avisos — considere revisar os warnings.${RESET}\n`)
  }
}

// ─── 5. Posta como Commit Comment no GitHub ──────────────────────────────────

function postCommitComment(sha: string, result: ReviewResult): Promise<void> {
  return new Promise((resolve, reject) => {
    if (!GITHUB_TOKEN) {
      reject(new Error('GITHUB_TOKEN não configurado'))
      return
    }

    const errors   = result.problemas.filter(p => p.tipo === 'error')
    const warnings = result.problemas.filter(p => p.tipo === 'warning')
    const hints    = result.problemas.filter(p => p.tipo === 'suggestion')

    const status = result.aprovado ? '✅ Aprovado' : '❌ Bloqueado'

    let body = `## 🤖 Claude Review — ${status}\n\n`
    body += `> ${result.resumo}\n\n`

    if (result.problemas.length === 0) {
      body += '_Nenhum problema encontrado._\n'
    }

    if (errors.length > 0) {
      body += `### ❌ Erros (${errors.length})\n`
      for (const p of errors) {
        body += `- **\`${p.arquivo}:${p.linha}\`** — ${p.descricao}\n`
        body += `  > 💡 ${p.sugestao}\n`
      }
      body += '\n'
    }

    if (warnings.length > 0) {
      body += `### ⚠️ Warnings (${warnings.length})\n`
      for (const p of warnings) {
        body += `- **\`${p.arquivo}:${p.linha}\`** — ${p.descricao}\n`
        body += `  > 💡 ${p.sugestao}\n`
      }
      body += '\n'
    }

    if (hints.length > 0) {
      body += `### 💡 Sugestões (${hints.length})\n`
      for (const p of hints) {
        body += `- **\`${p.arquivo}:${p.linha}\`** — ${p.descricao}\n`
        body += `  > ${p.sugestao}\n`
      }
    }

    body += `\n---\n_Review gerado automaticamente por Claude Reviewer_`

    const payload = JSON.stringify({ body })

    const req = https.request({
      hostname: 'api.github.com',
      path:     `/repos/${GITHUB_OWNER}/${GITHUB_REPO}/commits/${sha}/comments`,
      method:   'POST',
      headers: {
        'Authorization': `Bearer ${GITHUB_TOKEN}`,
        'Accept':        'application/vnd.github+json',
        'Content-Type':  'application/json',
        'User-Agent':    'claude-reviewer',
        'Content-Length': Buffer.byteLength(payload),
      },
    }, res => {
      if (res.statusCode === 201) resolve()
      else reject(new Error(`GitHub API retornou ${res.statusCode}`))
    })

    req.on('error', reject)
    req.write(payload)
    req.end()
  })
}

// ─── 6. Orquestrador principal ───────────────────────────────────────────────

async function main() {
  let commits: string[]
  try {
    commits = getNewCommits()
  } catch {
    process.exit(0)
  }

  if (commits.length === 0) {
    process.exit(0)
  }

  console.log(`\n🤖 Claude Reviewer — analisando ${commits.length} commit(s)...`)
  console.log(`📁 Repo: ${GITHUB_OWNER}/${GITHUB_REPO}\n`)

  let hasBlockingError = false

  for (const sha of commits) {
    console.log(`🔍 Analisando ${sha.slice(0, 7)}...`)

    try {
      const diff   = getDiff(sha)
      const result = runClaudeReview(diff)

      printReview(sha, result)

      if (GITHUB_TOKEN) {
        try {
          await postCommitComment(sha, result)
          console.log(`📌 Review postado no GitHub — ${sha.slice(0, 7)}`)
        } catch (err) {
          console.error(`⚠ Não foi possível postar no GitHub: ${err}`)
        }
      } else {
        console.log(`${DIM}ℹ GITHUB_TOKEN não configurado — review apenas no terminal${RESET}`)
      }

      if (!result.aprovado) {
        hasBlockingError = true
      }
    } catch (err: any) {
      console.error(`⚠ Erro ao analisar ${sha.slice(0, 7)}: ${err.message}`)
      // Erro no review nunca bloqueia o push
    }
  }

  process.exit(hasBlockingError ? 1 : 0)
}

main().catch(err => {
  console.error(`\n⚠ Erro no Claude Reviewer: ${err.message}`)
  process.exit(0) // Falha no script nunca bloqueia o push
})
```

---

### 9. tsconfig.json

```json
{
  "compilerOptions": {
    "target": "ES2020",
    "module": "commonjs",
    "esModuleInterop": true,
    "strict": true,
    "outDir": "dist",
    "rootDir": "src",
    "declaration": false,
    "sourceMap": false
  },
  "include": ["src/**/*"]
}
```

---

### 10. .env.example

```env
# Configuração do Claude Reviewer
# O GITHUB_TOKEN deve ser configurado na máquina de cada dev (não commitar valores reais)

GITHUB_TOKEN=ghp_...

# GITHUB_OWNER e GITHUB_REPO são detectados automaticamente via git remote.
# Não é necessário configurar manualmente.
```

---

## Setup por dev — feito UMA vez

```bash
# 1. Clonar o repositório do reviewer
git clone https://github.com/sua-org/claude-reviewer.git ~/claude-reviewer

# 2. Rodar o setup (instala dependências + configura hook global)
cd ~/claude-reviewer
./setup.sh

# 3. Confirmar que o Claude CLI está autenticado
claude --version

# Pronto. Todo git push em qualquer repo agora passa pelo review.
```

Para Windows:

```powershell
# 1. Clonar
git clone https://github.com/sua-org/claude-reviewer.git $HOME\claude-reviewer

# 2. Setup
cd $HOME\claude-reviewer
.\setup.ps1
```

---

## Como funciona o hook global

O `core.hooksPath` do Git redireciona **todos** os hooks de **todos** os repositórios para a pasta `~/claude-reviewer/hooks/`. O hook `pre-push` dentro dessa pasta:

1. Detecta automaticamente o `owner/repo` via `git remote get-url origin`
2. Extrai os commits que estão sendo enviados via stdin do pre-push
3. Busca o diff de cada commit
4. Envia para o Claude CLI
5. Exibe o resultado e posta no GitHub

Não é necessário configurar nada em cada repositório individualmente.

---

## Comportamento esperado por situação

| Situação | Terminal | GitHub | Push |
|---|---|---|---|
| Commit limpo | ✓ verde | Comment: aprovado | Segue |
| Só warnings | ⚠ amarelo | Comment: aprovado com avisos | Segue |
| Tem errors | ✗ vermelho | Comment: bloqueado | **Bloqueado** |
| Claude offline | Aviso silencioso | Nada postado | Segue |
| Sem token configurado | Review só no terminal | Nada postado | Segue |
| Repo sem remote | Nada acontece | — | Segue |

> Falhas no script nunca bloqueiam o push. O review é uma camada de segurança, não um ponto de falha.

---

## Bypass em emergência

```bash
git push --no-verify
```

O `--no-verify` bypassa todos os hooks. Disponível para emergências.

---

## Atualizando o reviewer

Quando houver uma nova versão, cada dev roda:

```bash
cd ~/claude-reviewer
git pull
npm run build
```

O hook já aponta para o diretório, então a atualização é imediata.

---

## Cuidados importantes

### Hooks locais de projeto

O `core.hooksPath` **sobrescreve** os hooks locais de cada repo (`.git/hooks/`). Se algum projeto usa hooks locais (lint-staged, commitlint, etc.), eles deixarão de funcionar.

**Solução:** O hook global pode ser estendido para chamar os hooks locais do projeto antes do review:

```bash
# Dentro do hooks/pre-push, antes do review:
LOCAL_HOOK=".git/hooks/pre-push"
if [ -f "$LOCAL_HOOK" ] && [ -x "$LOCAL_HOOK" ]; then
  "$LOCAL_HOOK" "$@"
  if [ $? -ne 0 ]; then
    exit 1  # Se o hook local falhar, respeita
  fi
fi
```

### Repositórios que não são do GitHub

O hook detecta `github.com` na URL do remote. Repos de outros hosts (GitLab, Bitbucket) serão ignorados silenciosamente — o push segue sem review.

---

## Editando o prompt de review

O prompt que o Claude recebe está em `prompts/review.md`. Para ajustar o comportamento do review:

1. Edite o arquivo `prompts/review.md` diretamente
2. Commit e push no repositório do reviewer
3. Cada dev roda `git pull` para receber a atualização
4. Não precisa rebuildar (`npm run build`) — o arquivo é lido em runtime

O placeholder `{{DIFF}}` é obrigatório — é onde o diff do commit é injetado.

Exemplos de customização: adicionar regras específicas do time (ex: "sempre use types explícitos em TypeScript"), mudar a severidade de certos padrões, adicionar contexto sobre o projeto.

No futuro, é possível ter múltiplos prompts em `prompts/` (ex: `review-typescript.md`, `review-python.md`) e o script detectar a linguagem do projeto automaticamente.

---

## Próximos passos opcionais

- **Prompt por linguagem:** criar prompts especializados em `prompts/` (review-ts.md, review-py.md) e detectar automaticamente
- **Histórico local:** salvar os reviews em `~/.claude-reviews/` para consulta posterior
- **Allowlist/blocklist de repos:** arquivo de config para definir quais repos passam pelo review
- **GitHub Issues:** abrir Issue automaticamente quando houver erros críticos
- **Notificação Slack:** postar resumo do review no canal do time
