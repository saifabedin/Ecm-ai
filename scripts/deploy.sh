#!/usr/bin/env bash
set -euo pipefail

DEPLOY_BRANCH="${DEPLOY_BRANCH:-main}"
CURRENT_BRANCH="$(git branch --show-current)"

if [[ "$CURRENT_BRANCH" != "$DEPLOY_BRANCH" ]]; then
  echo "Refusing deployment: checked-out branch '$CURRENT_BRANCH' does not match DEPLOY_BRANCH '$DEPLOY_BRANCH'." >&2
  exit 1
fi

if [[ -n "$(git status --porcelain)" ]]; then
  echo "Refusing deployment: working tree is not clean." >&2
  exit 1
fi

echo "=== ECM-AI-OS Deploy ($DEPLOY_BRANCH) ==="
git fetch origin "$DEPLOY_BRANCH"
git pull --ff-only origin "$DEPLOY_BRANCH"
npm ci --omit=dev --no-audit --no-fund
pm2 startOrReload ecosystem.config.js --update-env
pm2 status
echo "=== Deploy complete ==="
