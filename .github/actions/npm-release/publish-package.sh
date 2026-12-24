#!/usr/bin/env bash
set -euo pipefail

tmp_dir=$(mktemp -d)
trap 'rm -rf "$tmp_dir"' EXIT

name=$(node -p "require('./package.json').name")
version=$(node -p "require('./package.json').version")
if [[ -z "$name" || "$name" == undefined || -z "$version" || "$version" == undefined ]]; then
  echo '::error::package.json must declare both name and version'
  exit 1
fi

if [[ "$REGISTRY" == github ]]; then
  registry_url=https://npm.pkg.github.com
  access=restricted
  npm_config=(--registry "$registry_url")
  if [[ "$name" != "$PACKAGE_SCOPE/"* ]]; then
    echo '::error::Package name must match the configured GitHub scope'
    exit 1
  fi
else
  registry_url=https://registry.npmjs.org
  access=$NPM_ACCESS
  npm_config=(--registry "$registry_url")
  # Scope the token to npmjs.org for the lookup and publish commands.
  if [[ -n "${NODE_AUTH_TOKEN:-}" ]]; then
    printf '%s\n' "//registry.npmjs.org/:_authToken=\${NODE_AUTH_TOKEN}" > "$tmp_dir/npmrc"
    npm_config+=(--userconfig "$tmp_dir/npmrc")
  fi
fi

if [[ "$SKIP_VERSION_CHECK" != true ]]; then
  if published=$(npm view "$name@$version" version "${npm_config[@]}" 2>"$tmp_dir/lookup-error"); then
    if [[ "$published" == "$version" ]]; then
      echo "$name@$version already published, skipping"
      exit 0
    fi
    if [[ -n "$published" ]]; then
      echo "::error::Unexpected version response for $name@$version"
      exit 1
    fi
  elif ! grep -Eq '^npm (error|ERR!) code E404$' "$tmp_dir/lookup-error"; then
    cat "$tmp_dir/lookup-error" >&2
    exit 1
  fi
fi

npm publish "${npm_config[@]}" --access "$access"
