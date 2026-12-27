#!/usr/bin/env bash
# Determine whether the package-manager smoke matrix is needed.
# Missing comparison history and manual dispatch deliberately run the full matrix.
set -euo pipefail

node_smoke=true

if [[ -n "${BASE_SHA:-}" ]] && git cat-file -e "${BASE_SHA}^{commit}" 2>/dev/null; then
  if git diff --quiet "$BASE_SHA" HEAD -- \
    .github/actions/node-ci-tasks \
    .github/actions/node-deps-cache \
    .github/actions/node-projects-ci \
    .github/actions/turbo \
    .github/workflows/node-ci.yml \
    .github/workflows/node-projects-ci.yml \
    .github/workflows/actionlint.yml \
    .github/scripts/detect-node-smoke-changes.sh \
    .github/scripts/reusable-actions.test.ts \
    .github/scripts/workflow-policy.test.ts \
    package.json bun.lock; then
    node_smoke=false
  fi
fi

echo "node-smoke=$node_smoke" >> "$GITHUB_OUTPUT"
