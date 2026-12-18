#!/usr/bin/env bash
# Resolve repository runtime pins and reject missing, floating, or conflicting versions.
set -euo pipefail

normalize() {
  local value="$1"
  value="${value#v}"
  if [[ ! "$value" =~ ^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$ ]]; then
    echo "Expected an exact stable runtime version (major.minor.patch)." >&2
    return 1
  fi
  printf '%s' "$value"
}

resolve() {
  local name="$1" file="$2" override="$3" explicit="${4:-}" value
  if [[ -n "$explicit" ]]; then
    file="$explicit"
    if [[ ! -f "$file" ]]; then
      echo "Missing version file: $file" >&2
      return 1
    fi
  elif [[ -f "$PROJECT_DIR/$file" ]]; then
    file="$PROJECT_DIR/$file"
  fi

  if [[ -f "$file" ]]; then
    value="$(normalize "$(tr -d '\r' < "$file")")" || return 1
    if [[ -n "$override" ]] && [[ "$(normalize "$override")" != "$value" ]]; then
      echo "$name input conflicts with $file." >&2
      return 1
    fi
  elif [[ -n "$override" ]]; then
    value="$(normalize "$override")" || return 1
  else
    echo "Missing $name runtime pin: commit $file with an exact version." >&2
    return 1
  fi
  printf '%s' "$value"
}

node_version="$(resolve Node.js .nvmrc "$NODE_OVERRIDE" "$NODE_FILE")" || exit 1
bun_version=''
if [[ "$REQUIRE_BUN" == true ]]; then
  bun_version="$(resolve Bun .bun-version "$BUN_OVERRIDE")" || exit 1
fi

printf 'node-version=%s\nbun-version=%s\n' "$node_version" "$bun_version" >> "$GITHUB_OUTPUT"
