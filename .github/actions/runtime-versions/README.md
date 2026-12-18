# Pinned runtime versions

Use exact versions (not major-only numbers, ranges, or `latest`) in the consuming repository:

- `.nvmrc` — Node.js, e.g. `24.24.0`.
- `.bun-version` — Bun, e.g. `1.4.5`.

The Node CI, Node projects CI, dependency setup, Next.js, Cloudflare build/preview, and Playwright workflows use these pins. The resolver checks the project directory, then the repository root. Legacy explicit exact version inputs can only be used when the corresponding file is absent or matches the input. Bun is only required by the dependency setup when using Bun.

## Updates

Dependabot continues to update action references and package dependencies. It cannot update these runtime files. Enable the Renovate GitHub App on each participating repository and extend the runtime-only configuration:

```json
{
  "extends": ["github>victory-sokolov/github-actions:renovate"]
}
```

Renovate proposes patch/minor updates and requires dashboard approval for major upgrades. PRs are not automatically merged. This config does not turn on the app by itself.

## Vulnerability monitoring

Add a small workflow to each consuming repository:

```yaml
name: Runtime security
on:
  pull_request:
    paths: ['**/.nvmrc', '**/.bun-version']
  schedule:
    - cron: '17 5 * * *'
  workflow_dispatch:
permissions:
  contents: read
jobs:
  scan:
    uses: victory-sokolov/github-actions/.github/workflows/runtime-security.yml@main
```

For Node-only projects pass `check-bun: false`. For nested projects pass `working-directory`. The Node.js security team's scanner checks the exact pin against known core vulnerabilities and end-of-life; OSV checks published advisories for the Bun npm package (which distributes the runtime). A failed scan requires review. Advisory databases are not exhaustive, and the scan does not inspect deployed binaries.

## Production parity and migration

Before updating a caller to this workflow, commit exact version files matching its deployed Node/Bun versions. Build and deploy using the same pins; Docker base image tags and platform runtime settings must also be updated in the same version PR when applicable. Do not copy the example versions blindly. The workflow does not modify production or silently upgrade runtimes. Cloudflare Workers' managed runtime is not Node.js and these pins apply to the build tooling. Roll out callers before merging changes referenced by `@main`.
