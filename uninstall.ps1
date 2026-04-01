Write-Host "Desinstalando Claude Reviewer..."

git config --global --unset core.hooksPath 2>$null
Remove-Item "$env:USERPROFILE\.claude-reviewer-path" -ErrorAction SilentlyContinue

Write-Host "Hook global removido."
