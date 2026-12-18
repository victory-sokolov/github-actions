#!/usr/bin/env bash
# Exercise runtime pin resolution without installing Node.js or Bun.
set -euo pipefail

resolver="$(cd "$(dirname "$0")" && pwd)/resolve.sh"
sandbox="$(mktemp -d)"
trap 'rm -rf "$sandbox"' EXIT
cd "$sandbox"
mkdir app

export PROJECT_DIR=app NODE_OVERRIDE='' NODE_FILE='' BUN_OVERRIDE='' REQUIRE_BUN=true
export GITHUB_OUTPUT="$sandbox/output"

run() {
  : > "$GITHUB_OUTPUT"
  bash "$resolver"
}

expect_failure() {
  if run; then
    echo "Expected runtime resolution to fail" >&2
    exit 1
  fi
}

expect_failure
printf 'v24.24.0\n' > .nvmrc
printf '1.4.5\n' > .bun-version
run
grep -qx 'node-version=24.24.0' "$GITHUB_OUTPUT"
grep -qx 'bun-version=1.4.5' "$GITHUB_OUTPUT"

printf '22.24.0\n' > app/.nvmrc
run
grep -qx 'node-version=22.24.0' "$GITHUB_OUTPUT"

NODE_OVERRIDE=24.24.0 expect_failure
NODE_FILE=.nvmrc NODE_OVERRIDE=24.24.0 run
grep -qx 'node-version=24.24.0' "$GITHUB_OUTPUT"
NODE_FILE=missing expect_failure

printf '24\n' > app/.nvmrc
expect_failure
rm app/.nvmrc .bun-version
expect_failure
REQUIRE_BUN=false run
grep -qx 'bun-version=' "$GITHUB_OUTPUT"
BUN_OVERRIDE=1.4.5 run
grep -qx 'bun-version=1.4.5' "$GITHUB_OUTPUT"
BUN_OVERRIDE=latest expect_failure

echo 'Runtime pin tests passed.'
