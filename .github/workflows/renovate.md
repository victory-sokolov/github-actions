# Renovate dependency updates

The reusable workflow `.github/workflows/renovate.yml` runs the official self-hosted Renovate action. It checks the calling repository only. No hosted Renovate App, custom runtime scripts, or per-project Renovate configuration is required.

## Setup

1. Create a GitHub App installation token or a personal access token for the selected repository. For a fine-grained PAT, grant Contents and Pull requests read/write, Issues read/write for the dependency dashboard, Checks read, and Dependabot alerts read if using GitHub vulnerability alerts. Add the token as an Actions secret named `RENOVATE_TOKEN`. Use a repository-scoped token rather than a broad personal token. For scheduled runs, use a valid long-lived PAT or adapt the caller to mint a fresh App token on every run.
2. In each project, keep exact runtime pins in `.nvmrc` (Node.js), `package.json` (`"packageManager": "bun@1.4.5"`) or `.bun-version` (Bun), and `.python-version` (Python) as applicable. Prefer one Bun version declaration per project; do not maintain two competing pins.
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
| Bun runtime | `package.json` (`packageManager`, `engines.bun`), `.bun-version` |
| Bun in GitHub Actions | Literal `oven-sh/setup-bun` `bun-version` inputs, reusable `bun-version` / `bun_version` input defaults, literal `bun_version` overrides and annotated `bun-version` overrides |
| Bun container images | `oven/bun` in Dockerfiles, Compose files and GitHub Actions |
| Python runtime | `.python-version` |
| JavaScript packages | `package.json`, npm/pnpm/Yarn/Bun lockfiles |
| Python packages | `pyproject.toml`, `uv.lock`, requirements files, Poetry and Pipenv lockfiles |

Renovate opens reviewed update PRs. It does not automatically merge them. OSV checks supported package advisories, including Bun's npm runtime package, and can open security update PRs. Node.js core runtime CVEs are not covered by Renovate's OSV integration; the Node.js version files receive regular version updates instead. Python runtime CVE coverage is also not guaranteed. Keep native/runtime security monitoring where necessary.

## Bun runtime resolution in reusable CI

For project workloads, the shared Node dependency cache, Node CI (including lockfile bootstrap), Expo CI/release/smoke workflows, Cloudflare deployments, Drizzle and database sync use the calling checkout's version files instead of hardcoded defaults. Explicit version overrides remain supported.

Resolution order:

1. An explicit `bun-version` (or `bun_version` for Expo/deploy) input, if nonempty.
2. A `.bun-version` file in the install/working directory, if present, or at the repository root.
3. The install/working directory's `package.json` (`packageManager` first, then `engines.bun`).
4. The root `package.json` (same fields), falling back to `latest` only if no Bun version is declared.

For the multi-project Node CI workflow, all projects share the repository root pin (or its explicit override). Put the common runtime pin at the root. Projects needing independent versions should call the single-project Node CI separately.

Tooling-only workflows (`actionlint.yml` and `template-sync.yml`) retain explicit Bun pins because they execute shared repository code, not the consumer application. Renovate tracks those pins natively.

Renovate groups compatible Bun updates under **Bun runtime**. Its GitHub Actions manager is restricted to Bun dependencies, and Dependabot continues to update action references. Dockerfile and Compose managers are restricted to `oven/bun` images. An explicit literal input default named `bun-version` or `bun_version` and literal `bun_version` overrides are recognized by the custom manager. For a literal hyphenated override on a custom action or reusable workflow (not the native setup-bun action), annotate it to avoid duplicate extraction:

```yaml
with:
  bun-version: '1.4.5' # renovate: bun
```

Prefer eliminating overrides so that updates to the project manifest automatically affect CI. Only use literal versions when an intentional independent pin is necessary. For production, pin the Bun image in the Dockerfile (for example `FROM oven/bun:1.4.5`) and review the image and manifest together. Renovate cannot update arbitrary shell scripts or unannotated custom YAML fields, and a floating `latest` value is not a reproducible pin.

Each calling repository still needs a scheduled/manual Renovate workflow and scoped token as described above; updating this shared workflow does not install it in every repository.
