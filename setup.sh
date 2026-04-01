#!/bin/bash
set -e

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
HOOKS_DIR="$SCRIPT_DIR/hooks"

echo ""
echo "============================================"
echo "  Claude Reviewer - Setup"
echo "============================================"
echo ""

# 1. Verifica Node.js
if ! command -v node &> /dev/null; then
  echo "[!] Node.js nao encontrado."
  if [[ "$OSTYPE" == "darwin"* ]]; then
    echo "    Abrindo pagina de instalacao..."
    open "https://nodejs.org/"
  elif command -v xdg-open &> /dev/null; then
    echo "    Abrindo pagina de instalacao..."
    xdg-open "https://nodejs.org/" 2>/dev/null || true
  else
    echo "    Instale em: https://nodejs.org/"
  fi
  echo "    Instale o Node.js e rode este setup novamente."
  exit 1
fi
echo "[ok] Node.js encontrado: $(node --version)"

# 2. Verifica Git
if ! command -v git &> /dev/null; then
  echo "[!] Git nao encontrado."
  echo "    Instale em: https://git-scm.com/"
  exit 1
fi
echo "[ok] Git encontrado: $(git --version)"

# 3. Instala dependencias do projeto
echo ""
echo "Instalando dependencias do projeto..."
npm install
npm run build

# 4. Verifica/instala Claude Code CLI
if ! command -v claude &> /dev/null; then
  echo ""
  echo "[i] Claude Code CLI nao encontrado. Instalando..."
  npm install -g @anthropic-ai/claude-code

  if ! command -v claude &> /dev/null; then
    echo "[!] Falha ao instalar Claude Code CLI."
    echo "    Tente manualmente: npm install -g @anthropic-ai/claude-code"
    exit 1
  fi
  echo "[ok] Claude Code CLI instalado."
else
  echo "[ok] Claude Code CLI encontrado."
fi

# 5. Verifica autenticacao do Claude
echo ""
echo "Verificando autenticacao do Claude..."
if ! claude --version &> /dev/null; then
  echo ""
  echo "[!] Claude Code CLI precisa ser autenticado."
  echo ""
  echo "    Voce tem o plano Max (app desktop)?"
  echo "    O Claude Code CLI usa a mesma conta do app."
  echo ""
  echo "    Para autenticar, rode:"
  echo "      claude auth login"
  echo ""
  echo "    Isso vai abrir o navegador para login."
  echo ""
  read -p "Deseja autenticar agora? (S/n) " -n 1 -r
  echo ""
  if [[ ! $REPLY =~ ^[Nn]$ ]]; then
    echo ""
    echo "Abrindo autenticacao..."
    claude auth login
    if [ $? -ne 0 ]; then
      echo "[!] Autenticacao falhou. Rode 'claude auth login' depois."
    else
      echo "[ok] Autenticado com sucesso."
    fi
  else
    echo "    Pulado. Rode 'claude auth login' antes do primeiro push."
  fi
else
  echo "[ok] Claude CLI autenticado."
fi

# 6. Verifica se ja existe um core.hooksPath configurado
CURRENT_HOOKS_PATH=$(git config --global core.hooksPath 2>/dev/null || echo "")
if [ -n "$CURRENT_HOOKS_PATH" ] && [ "$CURRENT_HOOKS_PATH" != "$HOOKS_DIR" ]; then
  echo ""
  echo "[!] Ja existe um core.hooksPath configurado:"
  echo "    Atual: $CURRENT_HOOKS_PATH"
  echo "    Novo:  $HOOKS_DIR"
  echo ""
  read -p "Deseja sobrescrever? (s/N) " -n 1 -r
  echo ""
  if [[ ! $REPLY =~ ^[Ss]$ ]]; then
    echo "Setup cancelado."
    exit 0
  fi
fi

# 7. Configura o hook global
git config --global core.hooksPath "$HOOKS_DIR"
chmod +x "$HOOKS_DIR/pre-commit"

# 8. Salva o caminho do reviewer para o hook encontrar
echo "$SCRIPT_DIR" > "$HOME/.claude-reviewer-path"

echo ""
echo "============================================"
echo "  Setup completo!"
echo "============================================"
echo ""
echo "  Todo git commit agora passa pelo Claude Review."
echo "  Resultados: terminal + HTML no navegador"
echo "  Analises salvas em: analise/"
echo ""
echo "  Bypass emergencia: git commit --no-verify"
echo "  Desinstalar:       ./uninstall.sh"
echo ""
