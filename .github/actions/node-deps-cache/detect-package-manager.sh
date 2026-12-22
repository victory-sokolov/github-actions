#!/usr/bin/env bash
set -euo pipefail

shopt -s nocasematch
case "$PACKAGE_MANAGER" in
  bun) manager=bun ;;
  pnpm) manager=pnpm ;;
  npm) manager=npm ;;
  auto)
    if [[ -f bun.lock || -f bun.lockb ]]; then
      manager=bun
    elif [[ -f pnpm-lock.yaml ]]; then
      manager=pnpm
    else
      manager=npm
    fi
    ;;
  *)
    echo "::error::Unsupported package manager '$PACKAGE_MANAGER'. Use bun, pnpm, npm, or auto."
    exit 1
    ;;
esac

case "$manager" in
  bun) lockfiles=(bun.lock bun.lockb) ;;
  pnpm) lockfiles=(pnpm-lock.yaml) ;;
  npm) lockfiles=(npm-shrinkwrap.json package-lock.json) ;;
esac

for lockfile in "${lockfiles[@]}"; do
  if [[ -f "$lockfile" ]]; then
    printf 'package-manager=%s\nlockfile=%s\n' "$manager" "$lockfile" >> "$GITHUB_OUTPUT"
    exit 0
  fi
done

echo "::error::Missing $manager lockfile in $PWD. Expected one of: ${lockfiles[*]}."
exit 1
