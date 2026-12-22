#!/usr/bin/env bash
set -euo pipefail

# actionlint 1.7.12 predates GitHub.com's self references and reusable job identity.
# The workflow smoke tests also exercise these references on GitHub Actions.
exec actionlint \
  -ignore 'specifying action "\$/\.github/actions/[a-z][a-z0-9-]*" in invalid format because ref is missing' \
  -ignore 'property "workflow_(repository|sha)" is not defined in object type \{check_run_id:'
