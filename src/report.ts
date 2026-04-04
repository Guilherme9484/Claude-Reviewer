import { writeFileSync, mkdirSync, existsSync } from 'fs'
import { execSync } from 'child_process'
import path from 'path'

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

interface RepoInfo {
  owner: string
  repo:  string
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function getBadge(tipo: string): string {
  const map: Record<string, { label: string; bg: string; color: string }> = {
    error:      { label: 'ERROR',      bg: '#e74c3c', color: '#fff' },
    warning:    { label: 'WARNING',    bg: '#f39c12', color: '#1a1a2e' },
    suggestion: { label: 'SUGGESTION', bg: '#3498db', color: '#fff' },
  }
  const b = map[tipo] || map.suggestion
  return `<span style="background:${b.bg};color:${b.color};padding:3px 10px;border-radius:4px;font-size:12px;font-weight:700;letter-spacing:0.5px;">${b.label}</span>`
}

function getImpactBadge(impacto: string): string {
  const map: Record<string, { label: string; border: string; color: string }> = {
    alto:  { label: 'ALTO',  border: '#e74c3c', color: '#e74c3c' },
    medio: { label: 'MEDIO', border: '#f39c12', color: '#f39c12' },
    baixo: { label: 'BAIXO', border: '#8892b0', color: '#8892b0' },
  }
  const b = map[impacto] || map.baixo
  return `<span style="background:transparent;color:${b.color};padding:2px 8px;border-radius:4px;font-size:11px;font-weight:600;letter-spacing:0.5px;border:1px solid ${b.border};">${b.label}</span>`
}

function renderProblemas(problemas: Problema[]): string {
  if (problemas.length === 0) return ''

  return problemas.map(p => `
    <div style="background:#16213e;border-radius:8px;padding:20px;margin-bottom:16px;border-left:4px solid ${
      p.tipo === 'error' ? '#e74c3c' : p.tipo === 'warning' ? '#f39c12' : '#3498db'
    };">
      <div style="display:flex;align-items:center;gap:12px;margin-bottom:12px;flex-wrap:wrap;">
        ${getBadge(p.tipo)}
        ${p.impacto ? getImpactBadge(p.impacto) : ''}
        <code style="font-family:'Fira Code',Consolas,monospace;color:#a8b2d1;font-size:14px;">${escapeHtml(p.arquivo)}:${p.linha}</code>
      </div>
      <p style="color:#ccd6f6;margin:0 0 12px 0;font-size:15px;line-height:1.6;">${escapeHtml(p.descricao)}</p>
      <div style="background:#0a0e1a;border-radius:6px;padding:14px 18px;border:1px solid #233554;">
        <span style="color:#64ffda;font-size:12px;font-weight:600;text-transform:uppercase;letter-spacing:0.5px;">Sugestao</span>
        <p style="color:#8892b0;margin:8px 0 0 0;font-size:14px;line-height:1.5;">${escapeHtml(p.sugestao)}</p>
      </div>
    </div>
  `).join('')
}

function generateMarkdown(sha: string, result: ReviewResult, repo: RepoInfo): string {
  const short = sha.slice(0, 7)
  const timestamp = new Date().toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'medium' })

  const errors   = result.problemas.filter(p => p.tipo === 'error')
  const warnings = result.problemas.filter(p => p.tipo === 'warning')
  const hints    = result.problemas.filter(p => p.tipo === 'suggestion')

  const status = result.aprovado ? 'APROVADO' : 'BLOQUEADO'

  let md = `# Claude Review - ${status}\n\n`
  md += `**Repo:** ${repo.owner}/${repo.repo} | **Commit:** \`${short}\` | **Data:** ${timestamp}\n\n`
  md += `> ${result.resumo}\n\n`

  if (result.problemas.length === 0) {
    md += `_Nenhum problema encontrado._\n`
    return md
  }

  const counts = [
    errors.length > 0 ? `${errors.length} error${errors.length > 1 ? 's' : ''}` : '',
    warnings.length > 0 ? `${warnings.length} warning${warnings.length > 1 ? 's' : ''}` : '',
    hints.length > 0 ? `${hints.length} suggestion${hints.length > 1 ? 's' : ''}` : '',
  ].filter(Boolean).join(' | ')
  md += `**${counts}**\n\n---\n\n`

  const renderSection = (title: string, items: Problema[]) => {
    if (items.length === 0) return ''
    let s = `## ${title} (${items.length})\n\n`
    for (const p of items) {
      const icon = p.tipo === 'error' ? '\\u274C' : p.tipo === 'warning' ? '\\u26A0\\uFE0F' : '\\uD83D\\uDCA1'
      const impactoTag = p.impacto ? ` \\u2014 Impacto: **${p.impacto}**` : ''
      s += `### ${icon} \`${p.arquivo}:${p.linha}\`${impactoTag}\n\n`
      s += `${p.descricao}\n\n`
      s += `> **Sugestao:** ${p.sugestao}\n\n`
    }
    return s
  }

  md += renderSection('Erros', errors)
  md += renderSection('Warnings', warnings)
  md += renderSection('Sugestoes', hints)

  md += `---\n_Review gerado por Claude Reviewer_\n`
  return md
}

export function generateHtmlReport(sha: string, result: ReviewResult, repo: RepoInfo, skipPort?: number): string {
  const short = sha.slice(0, 7)
  const timestamp = new Date().toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'medium' })

  const errors   = result.problemas.filter(p => p.tipo === 'error')
  const warnings = result.problemas.filter(p => p.tipo === 'warning')
  const hints    = result.problemas.filter(p => p.tipo === 'suggestion')

  const statusColor = result.aprovado ? '#2ecc71' : '#e74c3c'
  const statusText  = result.aprovado ? 'APROVADO' : 'BLOQUEADO'
  const statusIcon  = result.aprovado ? '&#10003;' : '&#10007;'

  const counters = [
    errors.length   > 0 ? `<span style="color:#e74c3c;font-weight:600;">${errors.length} error${errors.length > 1 ? 's' : ''}</span>` : '',
    warnings.length > 0 ? `<span style="color:#f39c12;font-weight:600;">${warnings.length} warning${warnings.length > 1 ? 's' : ''}</span>` : '',
    hints.length    > 0 ? `<span style="color:#3498db;font-weight:600;">${hints.length} suggestion${hints.length > 1 ? 's' : ''}</span>` : '',
  ].filter(Boolean).join(' &nbsp;&middot;&nbsp; ')

  const markdown = generateMarkdown(sha, result, repo)
  const markdownEscaped = markdown.replace(/\\/g, '\\\\').replace(/`/g, '\\`').replace(/\$/g, '\\$')

  const html = `<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Claude Review - ${short}</title>
  <style>
    * { margin: 0; padding: 0; box-sizing: border-box; }
    body {
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
      background: #0a0e1a;
      color: #ccd6f6;
      min-height: 100vh;
      padding: 0;
    }
    .header {
      background: linear-gradient(135deg, #1a1a2e 0%, #16213e 100%);
      padding: 40px 0;
      border-bottom: 3px solid ${statusColor};
    }
    .container { max-width: 860px; margin: 0 auto; padding: 0 24px; }
    .header-row {
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      gap: 16px;
      flex-wrap: wrap;
    }
    .status-badge {
      display: inline-flex;
      align-items: center;
      gap: 10px;
      background: ${statusColor}22;
      border: 2px solid ${statusColor};
      color: ${statusColor};
      padding: 8px 20px;
      border-radius: 8px;
      font-size: 18px;
      font-weight: 700;
      letter-spacing: 1px;
      margin-bottom: 16px;
    }
    .copy-btn {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      background: #233554;
      color: #64ffda;
      border: 1px solid #64ffda44;
      padding: 10px 20px;
      border-radius: 8px;
      font-size: 14px;
      font-weight: 600;
      cursor: pointer;
      transition: all 0.2s;
    }
    .copy-btn:hover {
      background: #64ffda22;
      border-color: #64ffda;
    }
    .copy-btn.copied {
      background: #2ecc7133;
      color: #2ecc71;
      border-color: #2ecc71;
    }
    .skip-btn {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      background: #f39c1222;
      color: #f39c12;
      border: 1px solid #f39c1244;
      padding: 10px 20px;
      border-radius: 8px;
      font-size: 14px;
      font-weight: 600;
      cursor: pointer;
      transition: all 0.2s;
    }
    .skip-btn:hover {
      background: #f39c1233;
      border-color: #f39c12;
    }
    .skip-btn.copied {
      background: #2ecc7133;
      color: #2ecc71;
      border-color: #2ecc71;
    }
    .meta {
      display: flex;
      gap: 24px;
      color: #8892b0;
      font-size: 13px;
      margin-top: 12px;
      flex-wrap: wrap;
    }
    .meta span { display: flex; align-items: center; gap: 6px; }
    .summary {
      font-size: 17px;
      color: #a8b2d1;
      margin-top: 16px;
      line-height: 1.5;
    }
    .section { margin-top: 32px; }
    .section-title {
      font-size: 16px;
      font-weight: 600;
      color: #ccd6f6;
      margin-bottom: 16px;
      padding-bottom: 8px;
      border-bottom: 1px solid #233554;
    }
    .footer {
      text-align: center;
      color: #495670;
      font-size: 12px;
      padding: 32px 0;
      border-top: 1px solid #1a1a2e;
      margin-top: 40px;
    }
    @keyframes spin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }
  </style>
</head>
<body>
  <div class="header">
    <div class="container">
      <div class="header-row">
        <div class="status-badge">${statusIcon} ${statusText}</div>
        <div style="display:flex;gap:10px;flex-wrap:wrap;">
          <button class="copy-btn" onclick="copyMarkdown()" id="copyBtn">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>
            Copiar Markdown
          </button>
          ${skipPort ? `<button class="skip-btn" onclick="skipAndCommit()" id="skipBtn">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="5 4 15 12 5 20 5 4"/><line x1="19" y1="5" x2="19" y2="19"/></svg>
            Pular e Commitar
          </button>` : ''}
        </div>
      </div>
      <div class="meta">
        <span>Repo: <strong>${escapeHtml(repo.owner)}/${escapeHtml(repo.repo)}</strong></span>
        <span>Commit: <code style="font-family:'Fira Code',Consolas,monospace;">${short}</code></span>
        <span>${timestamp}</span>
      </div>
      <div class="summary">${escapeHtml(result.resumo)}</div>
      ${counters ? `<div style="margin-top:14px;font-size:14px;">${counters}</div>` : ''}
    </div>
  </div>

  <div class="container">
    ${errors.length > 0 ? `
    <div class="section">
      <div class="section-title">Erros (${errors.length})</div>
      ${renderProblemas(errors)}
    </div>` : ''}

    ${warnings.length > 0 ? `
    <div class="section">
      <div class="section-title">Warnings (${warnings.length})</div>
      ${renderProblemas(warnings)}
    </div>` : ''}

    ${hints.length > 0 ? `
    <div class="section">
      <div class="section-title">Sugestoes (${hints.length})</div>
      ${renderProblemas(hints)}
    </div>` : ''}
  </div>

  <div class="footer">
    Review gerado automaticamente por Claude Reviewer
  </div>

  <script>
    const MD_CONTENT = \`${markdownEscaped}\`;
    function copyMarkdown() {
      navigator.clipboard.writeText(MD_CONTENT).then(function() {
        var btn = document.getElementById('copyBtn');
        btn.classList.add('copied');
        btn.innerHTML = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg> Copiado!';
        setTimeout(function() {
          btn.classList.remove('copied');
          btn.innerHTML = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg> Copiar Markdown';
        }, 2500);
      });
    }
    function skipAndCommit() {
      var btn = document.getElementById('skipBtn');
      if (!btn) return;
      btn.disabled = true;
      btn.innerHTML = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="animation:spin 1s linear infinite"><circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/></svg> Commitando...';
      fetch('http://localhost:${skipPort || 0}/skip', { method: 'POST' })
        .then(function(r) { return r.json(); })
        .then(function(data) {
          btn.classList.add('copied');
          btn.innerHTML = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg> Commit realizado!';
        })
        .catch(function() {
          btn.disabled = false;
          btn.innerHTML = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="5 4 15 12 5 20 5 4"/><line x1="19" y1="5" x2="19" y2="19"/></svg> Falhou — timeout expirado';
          btn.style.color = '#e74c3c';
          btn.style.borderColor = '#e74c3c44';
        });
    }
  </script>
</body>
</html>`

  const reviewsDir = getReviewsDir(repo)
  const htmlPath = path.join(reviewsDir, `${short}.html`)
  writeFileSync(htmlPath, html, 'utf-8')
  return htmlPath
}

export function saveReviewLog(sha: string, result: ReviewResult, repo: RepoInfo): string {
  const short = sha.slice(0, 7)
  const reviewsDir = getReviewsDir(repo)

  const log = {
    sha,
    repo: `${repo.owner}/${repo.repo}`,
    data: new Date().toISOString(),
    ...result,
  }

  const jsonPath = path.join(reviewsDir, `${short}.json`)
  writeFileSync(jsonPath, JSON.stringify(log, null, 2), 'utf-8')
  return jsonPath
}

function getReviewsDir(repo: RepoInfo): string {
  const projectRoot = path.resolve(__dirname, '..')
  const reviewsDir = path.join(projectRoot, 'analise', `${repo.owner}_${repo.repo}`)
  if (!existsSync(reviewsDir)) {
    mkdirSync(reviewsDir, { recursive: true })
  }
  return reviewsDir
}

export function openInBrowser(filePath: string): void {
  const platform = process.platform
  const cmd = platform === 'win32'
    ? `start "" "${filePath}"`
    : platform === 'darwin'
      ? `open "${filePath}"`
      : `xdg-open "${filePath}"`

  try {
    execSync(cmd, { shell: 'cmd.exe', stdio: 'ignore' })
  } catch (err: any) {
    console.error(`Nao foi possivel abrir o navegador: ${err.message}`)
  }
}
