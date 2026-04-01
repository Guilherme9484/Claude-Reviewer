#!/bin/bash

echo ""
echo "Desinstalando Claude Reviewer..."

git config --global --unset core.hooksPath 2>/dev/null
rm -f "$HOME/.claude-reviewer-path"

echo "Hook global removido."
echo "  Os git hooks voltaram ao comportamento padrao (.git/hooks/)."
echo ""
