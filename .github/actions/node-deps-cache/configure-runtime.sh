#!/usr/bin/env bash
set -euo pipefail

runtime=${JS_CI_RUNTIME:-node}
case "$runtime" in
  node|bun) ;;
  *) echo "::error::Unsupported runtime. Use node or bun."; exit 1 ;;
esac

if [[ "$runtime" == bun ]]; then
  runtime_dir=$(mktemp -d "$RUNNER_TEMP/js-ci-runtime.XXXXXX")
  bun_path=$(command -v bun)
  # Bun uses the same node symlink technique for --bun. Keep it scoped to this job
  # so nested tools and explicit node shebangs also use the selected runtime.
  ln -s "$bun_path" "$runtime_dir/node"
  printf '%s\n' "$runtime_dir" >> "$GITHUB_PATH"

  if [[ "${REGISTRY:-npm}" == github ]]; then
    scope=${PACKAGE_SCOPE:-@${GITHUB_REPOSITORY_OWNER}}
    if [[ ! "$scope" =~ ^@[a-zA-Z0-9][a-zA-Z0-9._-]*$ ]]; then
      echo "::error::Invalid GitHub Packages scope."
      exit 1
    fi
    # Match setup-node's scoped registry behavior without storing the token itself.
    umask 077
    {
      printf '%s:registry=https://npm.pkg.github.com\n' "${scope,,}"
      # shellcheck disable=SC2016 -- npm/Bun expands the placeholder at install time.
      printf '%s\n' '//npm.pkg.github.com/:_authToken=${NODE_AUTH_TOKEN}'
    } > "$runtime_dir/.npmrc"
    printf 'NPM_CONFIG_USERCONFIG=%s\n' "$runtime_dir/.npmrc" >> "$GITHUB_ENV"
  fi
fi

printf 'JS_CI_RUNTIME=%s\n' "$runtime" >> "$GITHUB_ENV"
