# Renovate dependency updates

The reusable workflow `.github/workflows/renovate.yml` runs the official self-hosted Renovate action. It checks the calling repository only. No hosted Renovate App, custom runtime scripts, or per-project Renovate configuration is required.

## Setup

1. Create a GitHub App installation token or a personal access token for the selected repository. For a fine-grained PAT, grant Contents and Pull requests read/write, Issues read/write for the dependency dashboard, Checks read, and Dependabot alerts read if using GitHub vulnerability alerts. Add the token as an Actions secret named `RENOVATE_TOKEN`. Use a repository-scoped token rather than a broad personal token. For scheduled runs, use a valid long-lived PAT or adapt the caller to mint a fresh App token on every run.
2. In each project, keep exact runtime pins in `.nvmrc` (Node.js), `.bun-version` (Bun) and `.python-version` (Python) as applicable.
3. Add `.github/workflows/renovate.yml`:

```yaml
name: Renovate Dependencies

on:
  schedule:
    - cron: '17 5 * * *'
  workflow_dispatch:

permissions:
  contents: read

jobs:
  renovate:
    uses: victory-sokolov/github-actions/.github/workflows/renovate.yml@main
    secrets:
      RENOVATE_TOKEN: ${{ secrets.RENOVATE_TOKEN }}
```

4. Once Renovate is verified to run, keep only the `github-actions` ecosystem in the project's `.github/dependabot.yml` to avoid duplicate package version update PRs. Keep Dependabot alerts enabled; if duplicate security PRs are created, disable Dependabot security updates separately only after verifying Renovate security remediation.

The shared repository itself runs the workflow daily and supports manual dispatch. The token must be configured there too.

## Supported files

| Type | Files |
| --- | --- |
| Node.js runtime | `.nvmrc`, `.node-version` |
| Bun runtime | `.bun-version` |
| Python runtime | `.python-version` |
| JavaScript packages | `package.json`, npm/pnpm/Yarn/Bun lockfiles |
| Python packages | `pyproject.toml`, `uv.lock`, requirements files, Poetry and Pipenv lockfiles |

Renovate opens reviewed update PRs. It does not automatically merge them. OSV checks supported package advisories, including Bun's npm runtime package, and can open security update PRs. Node.js core runtime CVEs are not covered by Renovate's OSV integration; the Node.js version files receive regular version updates instead. Python runtime CVE coverage is also not guaranteed. Keep native/runtime security monitoring where necessary.

This workflow does not modify existing CI runtime setup or production deployments. Configure those to consume the same exact pins and review matching Docker/runtime configuration changes with each upgrade.
