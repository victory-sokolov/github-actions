#!/usr/bin/env bash
set -euo pipefail

task=$1
shift

package_manager=${PACKAGE_MANAGER:-bun}
runtime=${JS_CI_RUNTIME:-node}
export PACKAGE_MANAGER="$package_manager" JS_CI_RUNTIME="$runtime"
bash "$(dirname "${BASH_SOURCE[0]}")/validate-runtime.sh"
case "$package_manager" in
  bun) turbo_runner=(bunx --no-install turbo); audit_flag=--moderate ;;
  pnpm) turbo_runner=(pnpm exec turbo); audit_flag=--audit-level=moderate ;;
  npm) turbo_runner=(npm exec --no -- turbo); audit_flag=--audit-level=moderate ;;
  *) echo "::error::Unsupported package manager: $package_manager"; exit 1 ;;
esac

run_args=(run)
if [[ "$runtime" == bun ]]; then
  turbo_runner=(bunx --bun --no-install turbo)
  run_args+=(--bun)
fi

if [[ "${USE_TURBO:-false}" == true && -f turbo.json ]]; then
  command=("${turbo_runner[@]}" run "$task")
  if [[ -n "${TURBO_FILTER:-}" ]]; then
    command+=(--filter="$TURBO_FILTER")
  fi
  if (( $# )); then
    command+=(-- "$@")
  fi
  TURBO_TELEMETRY_DISABLED=1 exec "${command[@]}"
fi

case "$task" in
  audit) exec "$package_manager" audit "$audit_flag" ;;
  knip) set -- --cache "$@" ;;
esac

if [[ "$package_manager" == npm && $# -gt 0 ]]; then
  set -- -- "$@"
fi
exec "$package_manager" "${run_args[@]}" "$task" "$@"
