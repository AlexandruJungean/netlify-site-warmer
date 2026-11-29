#!/usr/bin/env bash
# Creates the private GitHub repository for this folder and pushes it. Run once: bash setup.sh
set -euo pipefail
cd "$(dirname "$0")"

REPO="netlify-site-warmer"
DESCRIPTION="🔥 Scheduled keep-warm service that pings every site in a Netlify account to prevent function cold starts, built with Netlify Scheduled Functions and Node.js."
TOPICS="cold-start,cron,javascript,keep-warm,netlify,netlify-functions,nodejs,scheduled-functions,serverless"

command -v gh >/dev/null || { echo "GitHub CLI (gh) lipseste: instaleaza-l si ruleaza 'gh auth login'."; exit 1; }
gh auth status >/dev/null 2>&1 || { echo "Nu esti autentificat in gh: ruleaza 'gh auth login'."; exit 1; }

[ -d .git ] || git init -b main
git add -A
git diff --cached --quiet || git commit -m "Add scheduled function that keeps Netlify sites warm"

gh repo create "$REPO" --private --source . --remote origin --push --description "$DESCRIPTION"
gh repo edit --add-topic "$TOPICS"
echo "Gata: $(gh repo view --json url --jq .url)"
