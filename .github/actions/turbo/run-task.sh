#!/usr/bin/env bash
set -euo pipefail

task=$1

# GitHub Actions compares input values case-insensitively.
shopt -s nocasematch
case "${PACKAGE_MANAGER:-bun}" in
  pnpm)
    package_manager=pnpm
    turbo_runner=pnpm
    audit_flag=--audit-level=moderate
    ;;
  *)
    package_manager=bun
    turbo_runner=bunx
    audit_flag=--moderate
    ;;
esac

if [[ -f turbo.json ]]; then
  TURBO_TELEMETRY_DISABLED=1 exec "$turbo_runner" turbo run "$task" --filter="${TURBO_FILTER:-}"
fi

case "$task" in
  audit) exec "$package_manager" audit "$audit_flag" ;;
  knip) exec "$package_manager" run knip --cache ;;
  *) exec "$package_manager" run "$task" ;;
esac
