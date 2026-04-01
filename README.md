<p align="center">
  <img src="https://img.shields.io/badge/Claude-AI%20Code%20Review-blueviolet?style=for-the-badge&logo=data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSIyNCIgaGVpZ2h0PSIyNCIgdmlld0JveD0iMCAwIDI0IDI0IiBmaWxsPSJub25lIiBzdHJva2U9IndoaXRlIiBzdHJva2Utd2lkdGg9IjIiPjxwYXRoIGQ9Ik0xMiAyTDIgN2wxMCA1IDEwLTUtMTAtNXoiLz48cGF0aCBkPSJNMiAxN2wxMCA1IDEwLTUiLz48cGF0aCBkPSJNMiAxMmwxMCA1IDEwLTUiLz48L3N2Zz4=" alt="Claude Reviewer" />
</p>

<h1 align="center">Claude Reviewer</h1>

<p align="center">
  <strong>Automated AI code review on every commit.</strong><br/>
  Global Git hook + Claude Code CLI + interactive HTML reports.
</p>

<p align="center">
  <img src="https://img.shields.io/badge/TypeScript-3178C6?style=flat-square&logo=typescript&logoColor=white" alt="TypeScript" />
  <img src="https://img.shields.io/badge/Node.js-%3E%3D18-339933?style=flat-square&logo=node.js&logoColor=white" alt="Node >= 18" />
  <img src="https://img.shields.io/badge/Platform-Windows%20%7C%20macOS%20%7C%20Linux-blue?style=flat-square" alt="Platform" />
  <img src="https://img.shields.io/badge/Hook-pre--commit-orange?style=flat-square&logo=git&logoColor=white" alt="Hook" />
  <img src="https://img.shields.io/badge/AI-Claude%20Code%20CLI-blueviolet?style=flat-square" alt="Claude" />
  <img src="https://img.shields.io/badge/License-MIT-green?style=flat-square" alt="License" />
</p>

---

## About

Claude Reviewer is a developer tool that intercepts every `git commit` across all repositories on your machine, analyzes staged changes using AI (Claude Code CLI), and delivers feedback through three channels:

- **Terminal** — color-coded output with errors, warnings, and suggestions
- **HTML Report** — dark-themed interactive report with severity/impact badges and a "Copy as Markdown" button
- **JSON History** — structured log of every review for auditing and tracking

If critical errors are found, **the commit is blocked**. Warnings and suggestions are informational only.

> Internal reviewer failures never block commits. The hook only blocks when Claude identifies real errors in the code.

---

## How It Works

```
git commit
  |
  v
pre-commit hook (global via core.hooksPath)
  |
  v
git diff --cached --> Claude Code CLI --> Structured JSON
  |                                          |
  v                                          v
Terminal (colored output)             analise/{repo}/{sha}.json
  |                                   analise/{repo}/{sha}.html
  v                                          |
[error] --> BLOCKS commit                    v
[warn/suggestion] --> commit proceeds  Opens HTML report in browser
```

### Key Design Decisions

| Decision | Rationale |
|---|---|
| **Global hook** (`core.hooksPath`) | One setup covers all repos — no per-project configuration |
| **Claude Code CLI** (`claude -p`) | Runs locally on the dev machine, no server needed |
| **Prompt as external file** (`prompts/review.md`) | Edit review behavior without touching code — no rebuild needed |
| **Graceful degradation** | CLI offline? No internet? Hook silently passes — never blocks workflow |
| **Zero additional cost** | Uses each dev's existing Claude plan |

---

## Quick Start

### Windows

```powershell
git clone https://github.com/ImoveisAAA/claude-reviewer.git $HOME\claude-reviewer
cd $HOME\claude-reviewer
.\setup.ps1
```

### Linux / macOS

```bash
git clone https://github.com/ImoveisAAA/claude-reviewer.git ~/claude-reviewer
cd ~/claude-reviewer
chmod +x setup.sh && ./setup.sh
```

The setup script handles everything automatically:

| Step | What it does |
|---|---|
| **Prerequisites** | Checks Node.js and Git are installed |
| **Dependencies** | `npm install` + `npm run build` |
| **Claude CLI** | Installs via `npm install -g @anthropic-ai/claude-code` if missing |
| **PATH** (Windows) | Adds npm global directory to PATH if needed |
| **Authentication** | Detects if CLI is authenticated, offers to run `claude auth login` |
| **Global hook** | Configures `git config --global core.hooksPath` |
| **Config** | Saves reviewer path to `~/.claude-reviewer-path` |

After setup, every `git commit` in any repository is automatically reviewed.

---

## Authentication

Claude Code CLI uses the same account as the desktop app (Max plan). On first run, the setup offers to authenticate automatically. To do it manually:

```bash
claude auth login
```

The browser opens for Anthropic login. Once authenticated, the CLI stays configured permanently.

---

## Behavior Matrix

| Scenario | Terminal | HTML Report | Commit |
|---|---|---|---|
| No issues found | Green checkmark | Not opened | Proceeds |
| Warnings/suggestions only | Yellow/Blue | Opens | Proceeds |
| At least one error | Red | Opens | **Blocked** |
| Claude offline or internal error | Warning message | Not opened | Proceeds |
| No staged files | Silent skip | — | Proceeds |

---

## HTML Report

When issues are found, an interactive HTML report is generated and opened in the browser.

**Features:**

- Dark theme with responsive layout
- Severity badges: `ERROR` (red), `WARNING` (yellow), `SUGGESTION` (blue)
- Impact badges: `HIGH`, `MEDIUM`, `LOW`
- File and line number for each issue with fix suggestions
- **"Copy Markdown"** button to paste reviews into PRs, issues, or docs

---

## Review Prompt

The prompt lives in `prompts/review.md` and is read at runtime — edit it and the next commit uses the updated prompt immediately.

The review follows a **staff engineer mindset** with an automatic checklist:

- **Root cause** — does the change fix the real problem or is it a workaround?
- **Simplicity** — is there a simpler approach with the same result?
- **Minimal impact** — does the change touch only what's necessary?
- **Elegance** — would a senior approve this in production?
- **Verifiability** — is the code testable?
- **Consistency** — does it follow existing patterns?

The `{{DIFF}}` placeholder in the prompt file is required.

---

## Review History

Each review saves two files in `analise/{owner}_{repo}/`:

| File | Content |
|---|---|
| `{sha}.json` | Full analysis (summary, issues, impact, approval) |
| `{sha}.html` | Visual report (generated when issues are found) |

A unified log is saved at `analise/reviewer.log`. The `analise/` directory is in `.gitignore`.

---

## Project Structure

```
claude-reviewer/
├── setup.sh / setup.ps1           # Automated installation
├── uninstall.sh / uninstall.ps1   # Clean removal
├── install-hook.ps1               # Install hook on specific repo
├── hooks/
│   └── pre-commit                 # Global hook (shell script)
├── prompts/
│   └── review.md                  # Claude prompt (runtime-editable)
├── src/
│   ├── claude-review.ts           # Main orchestrator
│   └── report.ts                  # HTML + JSON + Markdown generation
├── analise/                       # Saved reviews (.gitignore)
├── dist/                          # Compiled build
├── package.json
└── tsconfig.json
```

---

## Tech Stack

| Technology | Purpose |
|---|---|
| **TypeScript** | Type-safe main logic and report generation |
| **Node.js** | Runtime (only native modules: `child_process`, `fs`, `path`) |
| **Claude Code CLI** | AI-powered diff analysis |
| **Git Hooks** | `core.hooksPath` for global pre-commit interception |
| **HTML/CSS** | Dark-themed interactive report with zero dependencies |

---

## Bypass

To skip the review in emergencies:

```bash
git commit --no-verify
```

## Update

```bash
cd ~/claude-reviewer
git pull
npm run build
```

## Uninstall

```bash
# Linux/macOS
./uninstall.sh

# Windows
.\uninstall.ps1
```

Removes the global hook and restores default Git behavior.

---

## Local Hooks Compatibility

The global `core.hooksPath` overrides local hooks (`.git/hooks/`). If a project uses local hooks (husky, lint-staged), they can be invoked within the global hook or configured via tools that work independently of `core.hooksPath`.

## Known Limitations

| Limitation | Details |
|---|---|
| Diff size | Truncated at 800 lines for very large commits |
| Ignored files | Binaries, lock files, `dist/`, `node_modules/` |
| Review time | ~10-30s per commit depending on diff size |
| First commit | Repos without prior HEAD use safe fallback |

---

## Contributing

Contributions are welcome! Feel free to open issues or submit pull requests.

1. Fork the repository
2. Create your feature branch (`git checkout -b feature/amazing-feature`)
3. Commit your changes (`git commit -m 'Add amazing feature'`)
4. Push to the branch (`git push origin feature/amazing-feature`)
5. Open a Pull Request

---

## License

MIT License. See [LICENSE](LICENSE) for details.

---

<p align="center">
  Built with Claude Code CLI by <a href="https://github.com/ImoveisAAA">ImoveisAAA</a>
</p>
#   C l a u d e - R e v i e w e r  
 #   C l a u d e - R e v i e w e r  
 