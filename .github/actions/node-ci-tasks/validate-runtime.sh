#!/usr/bin/env bash
set -euo pipefail

case "${JS_CI_RUNTIME:-node}" in
  node) ;;
  bun)
    if [[ "${PACKAGE_MANAGER:-bun}" != bun ]]; then
      echo "::error::runtime=bun requires package-manager=bun."
      exit 1
    fi
    ;;
  *) echo "::error::Unsupported runtime. Use node or bun."; exit 1 ;;
esac
