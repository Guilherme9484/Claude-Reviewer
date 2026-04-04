import { execSync, spawnSync } from 'child_process'
import { readFileSync, existsSync, appendFileSync, mkdirSync, writeFileSync, unlinkSync } from 'fs'
import { tmpdir } from 'os'
import path from 'path'
import http from 'http'
import { generateHtmlReport, saveReviewLog, openInBrowser } from './report'

// --- Configuracao ---

const REVIEWER_DIR = path.resolve(__dirname, '..')
const PROMPT_FILE  = path.join(REVIEWER_DIR, 'prompts', 'review.md')
const LOG_FILE     = path.join(REVIEWER_DIR, 'analise', 'reviewer.log')

// Sem limites artificiais — o Claude CLI gerencia o proprio contexto.
// O script coleta tudo que for relevante e deixa o Claude decidir o que analisar.

function log(msg: string): void {
  const line = `[${new Date().toISOString()}] ${msg}`
  console.log(msg)
  try {
    mkdirSync(path.dirname(LOG_FILE), { recursive: true })
    appendFileSync(LOG_FILE, line + '\n', 'utf-8')
  } catch { /* nunca bloqueia */ }
}

function getRepoInfo(): { owner: string; repo: string } {
  try {
    const remoteUrl = execSync('git remote get-url origin', { encoding: 'utf-8' }).trim()
    const match = remoteUrl.match(/github\.com[:/](.+?)\/(.+?)(?:\.git)?$/)
    if (match) return { owner: match[1], repo: match[2] }
  } catch { /* sem remote */ }
  return { owner: 'local', repo: 'repo' }
}

const { owner: GITHUB_OWNER, repo: GITHUB_REPO } = getRepoInfo()

// --- Tipos ---

interface Problema {
  arquivo: string
  linha:   number
  tipo:    'error' | 'warning' | 'suggestion'
  impacto?: 'alto' | 'medio' | 'baixo'
  descricao: string
  sugestao:  string
}

interface ReviewResult {
  resumo:    string
  problemas: Problema[]
  aprovado:  boolean
}

interface FileContext {
  filePath: string
  content: string
  dependents: string[]     // arquivos que importam/referenciam este
  dependencies: string[]   // arquivos que este importa
}

// --- 1. Pega diff das alteracoes staged (pre-commit) ---

function getStagedDiff(): string {
  const IGNORED_PATTERNS = [
    'package-lock.json',
    'yarn.lock',
    'pnpm-lock.yaml',
    '.png', '.jpg', '.jpeg', '.gif', '.svg', '.ico', '.pdf',
    'dist/', 'build/', 'node_modules/',
    '.min.js', '.min.css',
  ]

  const diff = execSync('git diff --cached --unified=5', { encoding: 'utf-8' })

  const lines = diff.split('\n')
  const filtered = lines.filter(line => {
    if (!line.startsWith('diff --git')) return true
    return !IGNORED_PATTERNS.some(p => line.includes(p))
  })

  return filtered.join('\n')
}

// --- 2. Coleta contexto dos arquivos alterados ---

function getChangedFiles(): string[] {
  try {
    const output = execSync('git diff --cached --name-only', { encoding: 'utf-8' })
    return output.trim().split('\n').filter(f => {
      if (!f.trim()) return false
      // Ignora binarios e arquivos nao-codigo
      const ignored = ['.png', '.jpg', '.jpeg', '.gif', '.svg', '.ico', '.pdf',
        '.lock', 'package-lock.json', 'yarn.lock', 'pnpm-lock.yaml',
        '.min.js', '.min.css']
      return !ignored.some(ext => f.endsWith(ext)) && !f.startsWith('dist/') && !f.startsWith('node_modules/')
    })
  } catch {
    return []
  }
}

function getStagedFileContent(filePath: string): string {
  try {
    // Pega a versao staged do arquivo (nao a do working directory)
    return execSync(`git show :${filePath}`, { encoding: 'utf-8' })
  } catch {
    // Arquivo novo que ainda nao tem versao no index — le do disco
    try {
      return readFileSync(filePath, 'utf-8')
    } catch {
      return '[arquivo nao encontrado]'
    }
  }
}

function findDependents(filePath: string): string[] {
  // Encontra arquivos que importam/referenciam o arquivo alterado
  const baseName = path.basename(filePath, path.extname(filePath))
  const relativePath = filePath.replace(/\\/g, '/')

  // Monta patterns de busca: import do arquivo por nome ou caminho
  const patterns = [
    relativePath.replace(/\.(ts|tsx|js|jsx|py|go|rs)$/, ''),  // import sem extensao
    baseName,  // import pelo nome do modulo
  ]

  const dependents: Set<string> = new Set()

  for (const pattern of patterns) {
    try {
      // git grep e mais rapido e respeita o .gitignore
      const result = execSync(
        `git grep -l "${pattern}" -- "*.ts" "*.tsx" "*.js" "*.jsx" "*.py" "*.go" "*.rs" 2>/dev/null || true`,
        { encoding: 'utf-8' }
      )
      const files = result.trim().split('\n').filter(f => f.trim() && f !== filePath)
      files.forEach(f => dependents.add(f))
    } catch { /* ignora */ }
  }

  // Remove o proprio arquivo
  dependents.delete(filePath)
  return [...dependents]
}

function findDependencies(filePath: string): string[] {
  // Encontra arquivos que o arquivo alterado importa
  try {
    const content = getStagedFileContent(filePath)
    const dependencies: Set<string> = new Set()

    // Regex para imports TypeScript/JavaScript
    const importPatterns = [
      /from\s+['"]([^'"]+)['"]/g,            // import x from './file'
      /require\s*\(\s*['"]([^'"]+)['"]\s*\)/g, // require('./file')
      /import\s*\(\s*['"]([^'"]+)['"]\s*\)/g,  // dynamic import('./file')
    ]

    for (const regex of importPatterns) {
      let match
      while ((match = regex.exec(content)) !== null) {
        const importPath = match[1]
        // Ignora pacotes npm (sem ./ ou ../)
        if (!importPath.startsWith('.')) continue

        // Resolve o caminho relativo
        const dir = path.dirname(filePath)
        const resolved = path.join(dir, importPath).replace(/\\/g, '/')

        // Tenta encontrar o arquivo com diferentes extensoes
        const extensions = ['', '.ts', '.tsx', '.js', '.jsx', '/index.ts', '/index.tsx', '/index.js']
        for (const ext of extensions) {
          const fullPath = resolved + ext
          try {
            execSync(`git ls-files --error-unmatch "${fullPath}" 2>/dev/null`, { encoding: 'utf-8' })
            dependencies.add(fullPath)
            break
          } catch { /* tenta proxima extensao */ }
        }
      }
    }

    // Python imports
    const pyPatterns = [
      /from\s+(\S+)\s+import/g,    // from module import x
      /^import\s+(\S+)/gm,          // import module
    ]

    if (filePath.endsWith('.py')) {
      for (const regex of pyPatterns) {
        let match
        while ((match = regex.exec(content)) !== null) {
          const modulePath = match[1].replace(/\./g, '/') + '.py'
          try {
            execSync(`git ls-files --error-unmatch "${modulePath}" 2>/dev/null`, { encoding: 'utf-8' })
            dependencies.add(modulePath)
          } catch { /* nao e arquivo local */ }
        }
      }
    }

    return [...dependencies]
  } catch {
    return []
  }
}

function buildContext(changedFiles: string[]): string {
  if (changedFiles.length === 0) return '[nenhum arquivo de codigo alterado]'

  const sections: string[] = []

  for (const filePath of changedFiles) {
    // 1. Arquivo completo (versao staged)
    const content = getStagedFileContent(filePath)

    let section = `### Arquivo alterado: ${filePath}\n`
    section += '```\n' + content + '\n```\n'

    // 2. Dependentes (quem chama/usa este arquivo)
    const dependents = findDependents(filePath)
    if (dependents.length > 0) {
      section += `\n#### Dependentes de ${filePath} (${dependents.length} arquivo(s) que chamam/usam):\n`
      for (const dep of dependents) {
        const depContent = getStagedFileContent(dep)
        section += `\n**${dep}:**\n\`\`\`\n${depContent}\n\`\`\`\n`
      }
    }

    // 3. Dependencias (de quem este arquivo depende — imports locais)
    const dependencies = findDependencies(filePath)
    if (dependencies.length > 0) {
      section += `\n#### Dependencias de ${filePath} (${dependencies.length} arquivo(s) que importa):\n`
      for (const dep of dependencies) {
        const depContent = getStagedFileContent(dep)
        section += `\n**${dep}:**\n\`\`\`\n${depContent}\n\`\`\`\n`
      }
    }

    sections.push(section)
  }

  return sections.join('\n---\n\n')
}

// --- 3. Carrega o prompt e chama o Claude Code CLI ---

function loadPrompt(diff: string, context: string): string {
  if (!existsSync(PROMPT_FILE)) {
    throw new Error(`Arquivo de prompt nao encontrado: ${PROMPT_FILE}`)
  }
  const template = readFileSync(PROMPT_FILE, 'utf-8')
  return template
    .replace('{{DIFF}}', diff)
    .replace('{{CONTEXT}}', context)
}

function resolveClaudePath(): string {
  if (process.platform === 'win32') {
    const npmDirs = [
      process.env.APPDATA ? `${process.env.APPDATA}\\npm` : '',
      process.env.USERPROFILE ? `${process.env.USERPROFILE}\\AppData\\Roaming\\npm` : '',
      process.env.LOCALAPPDATA ? `${process.env.LOCALAPPDATA}\\npm` : '',
    ].filter(Boolean)

    for (const dir of npmDirs) {
      const cmdPath = path.join(dir, 'claude.cmd')
      if (existsSync(cmdPath)) return cmdPath
    }

    try {
      const found = execSync('where claude.cmd', { encoding: 'utf-8', shell: 'cmd.exe' })
        .trim().split('\n')[0].trim()
      if (found) return found
    } catch { /* ignorar */ }
  } else {
    try {
      const found = execSync('which claude', { encoding: 'utf-8' }).trim()
      if (found) return found
    } catch { /* ignorar */ }
  }

  return 'claude'
}

function runClaudeReview(diff: string, context: string): ReviewResult {
  const prompt = loadPrompt(diff, context)

  const tmpPrompt  = path.join(tmpdir(), `claude-review-prompt-${Date.now()}.txt`)
  const tmpScript  = path.join(tmpdir(), `claude-review-runner-${Date.now()}.mjs`)
  const tmpOut     = path.join(tmpdir(), `claude-review-out-${Date.now()}.txt`)

  try {
    writeFileSync(tmpPrompt, prompt, 'utf-8')

    const claudePath = resolveClaudePath()
    const runnerScript = `
import { spawnSync } from 'child_process';
import { readFileSync, writeFileSync } from 'fs';
const prompt = readFileSync(${JSON.stringify(tmpPrompt)}, 'utf-8');
const claudeBin = ${JSON.stringify(claudePath)};
const result = spawnSync(claudeBin, ['-p'], {
  input: prompt,
  encoding: 'utf-8',
  timeout: 300000,  // 5 minutos — sem pressa, analise completa
  maxBuffer: 10 * 1024 * 1024,
  shell: process.platform === 'win32',
});
if (result.error) throw result.error;
if (result.status !== 0) throw new Error((result.stderr || '').slice(0, 300));
writeFileSync(${JSON.stringify(tmpOut)}, result.stdout || '', 'utf-8');
`
    writeFileSync(tmpScript, runnerScript, 'utf-8')

    execSync(`node ${tmpScript}`, {
      encoding: 'utf-8',
      timeout: 310_000,  // 5min + margem — deixa o Claude trabalhar sem pressa
    })

    let stdout = readFileSync(tmpOut, 'utf-8').trim()

    // Remove blocos de markdown caso o Claude retorne ```json ... ```
    stdout = stdout.replace(/^```(?:json)?\s*/i, '').replace(/\s*```\s*$/i, '').trim()

    try {
      return JSON.parse(stdout) as ReviewResult
    } catch {
      throw new Error(`Claude retornou resposta invalida:\n${stdout.slice(0, 200)}`)
    }

  } catch (err: any) {
    if (err.message?.includes('retornou resposta invalida')) throw err
    throw new Error(`Claude Code CLI nao encontrado: ${err.message?.slice(0, 300) ?? 'erro desconhecido'}`)
  } finally {
    for (const f of [tmpPrompt, tmpScript, tmpOut]) {
      try { unlinkSync(f) } catch { /* nao bloqueia */ }
    }
  }
}

// --- 4. Exibe no terminal ---

const RESET  = '\x1b[0m'
const RED    = '\x1b[31m'
const YELLOW = '\x1b[33m'
const BLUE   = '\x1b[34m'
const GREEN  = '\x1b[32m'
const BOLD   = '\x1b[1m'
const DIM    = '\x1b[2m'

function printReview(result: ReviewResult, changedFiles: string[], contextStats: { dependents: number; dependencies: number }): void {
  log(`\n-- Claude Review ----------------------------------------`)
  log(result.resumo)
  log(`${DIM}Arquivos alterados: ${changedFiles.length} | Dependentes analisados: ${contextStats.dependents} | Dependencias analisadas: ${contextStats.dependencies}${RESET}`)

  if (result.problemas.length === 0) {
    log(`${GREEN}${BOLD}Nenhum problema encontrado — commit liberado.${RESET}`)
    return
  }

  log('')
  for (const p of result.problemas) {
    const icon = p.tipo === 'error'
      ? `${RED}[ERROR]${RESET}`
      : p.tipo === 'warning'
        ? `${YELLOW}[WARN] ${RESET}`
        : `${BLUE}[HINT] ${RESET}`

    const impacto = p.impacto ? ` [${p.impacto.toUpperCase()}]` : ''
    log(`${icon}${impacto} ${BOLD}${p.arquivo}:${p.linha}${RESET}`)
    log(`  ${p.descricao}`)
    log(`  Sugestao: ${p.sugestao}`)
    log('')
  }

  if (!result.aprovado) {
    log(`${RED}${BOLD}Commit BLOQUEADO — corrija os erros acima e tente novamente.${RESET}`)
    log(`Dica: git commit --no-verify para bypassar em emergencia\n`)
  } else {
    log(`${YELLOW}Commit liberado com avisos — considere revisar os warnings.${RESET}\n`)
  }
}

// --- 5. Servidor de skip ---

const SKIP_TIMEOUT_MS = 5 * 60 * 1000 // 5 minutos

function startSkipServer(): Promise<{ port: number; waitForSkip: () => Promise<boolean> }> {
  return new Promise((resolveStart) => {
    let resolveSkip: (skipped: boolean) => void

    const skipPromise = new Promise<boolean>((res) => { resolveSkip = res })

    const server = http.createServer((req, res) => {
      res.setHeader('Access-Control-Allow-Origin', '*')
      res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS')
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type')

      if (req.method === 'OPTIONS') {
        res.writeHead(204)
        res.end()
        return
      }

      if (req.method === 'POST' && req.url === '/skip') {
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ ok: true, message: 'Commit liberado' }))
        log('[Skip Server] Commit liberado pelo usuario via browser.')
        server.close()
        resolveSkip(true)
        return
      }

      res.writeHead(404)
      res.end()
    })

    server.listen(0, '127.0.0.1', () => {
      const addr = server.address()
      const port = typeof addr === 'object' && addr ? addr.port : 0

      const timer = setTimeout(() => {
        log('[Skip Server] Timeout — ninguem clicou. Commit bloqueado.')
        server.close()
        resolveSkip(false)
      }, SKIP_TIMEOUT_MS)

      server.on('close', () => clearTimeout(timer))

      resolveStart({
        port,
        waitForSkip: () => skipPromise,
      })
    })
  })
}

// --- 6. Orquestrador principal ---

async function main() {
  log('\n[Claude Reviewer] iniciando pre-commit...')

  const diff = getStagedDiff()

  if (!diff.trim()) {
    log('Nenhuma alteracao staged. Pulando review.')
    process.exit(0)
  }

  log(`Repo: ${GITHUB_OWNER}/${GITHUB_REPO}`)

  // Coleta contexto dos arquivos alterados
  const changedFiles = getChangedFiles()
  log(`Arquivos alterados: ${changedFiles.join(', ')}`)

  log('Coletando contexto (dependentes + dependencias)...')
  const context = buildContext(changedFiles)

  // Estatisticas do contexto
  let totalDependents = 0
  let totalDependencies = 0
  for (const f of changedFiles) {
    totalDependents += findDependents(f).length
    totalDependencies += findDependencies(f).length
  }
  const contextStats = { dependents: totalDependents, dependencies: totalDependencies }
  log(`Contexto: ${totalDependents} dependente(s), ${totalDependencies} dependencia(s)`)

  log('Analisando com Claude...\n')

  let sha = 'staged'
  try {
    sha = execSync('git rev-parse --short HEAD', { encoding: 'utf-8' }).trim() + '-pre'
  } catch { /* primeiro commit, sem HEAD */ }

  const repoInfo = { owner: GITHUB_OWNER, repo: GITHUB_REPO }

  try {
    const result = runClaudeReview(diff, context)
    printReview(result, changedFiles, contextStats)

    try {
      saveReviewLog(sha, result, repoInfo)
    } catch { /* nao bloqueia */ }

    if (result.aprovado) {
      if (result.problemas.length > 0) {
        try {
          const htmlPath = generateHtmlReport(sha, result, repoInfo)
          openInBrowser(htmlPath)
          log(`Relatorio: ${htmlPath}`)
        } catch { /* nao bloqueia */ }
      }
      process.exit(0)
    }

    // Review bloqueado — inicia servidor de skip e aguarda decisao do usuario
    const { port, waitForSkip } = await startSkipServer()
    log(`[Skip Server] Aguardando decisao em http://127.0.0.1:${port} (timeout: 5min)`)

    try {
      const htmlPath = generateHtmlReport(sha, result, repoInfo, port)
      openInBrowser(htmlPath)
      log(`Relatorio: ${htmlPath}`)
    } catch { /* nao bloqueia */ }

    const skipped = await waitForSkip()
    process.exit(skipped ? 0 : 1)

  } catch (err: any) {
    log(`Erro no review: ${err.message}`)
    process.exit(0) // erro interno nunca bloqueia commit
  }
}

main().catch(err => {
  log(`\nErro fatal no Claude Reviewer: ${err.message}`)
  process.exit(0)
})
