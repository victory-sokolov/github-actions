# Reusable GitHub Actions Workflows

This repository contains reusable GitHub Actions workflows for various automation tasks including Node.js CI, security scanning, and Dependabot PR management.

## 📋 Available Workflows

### CI/CD Workflows
1. **Node.js CI Workflow** - For Node.js projects with bun/pnpm support
2. **Swift CI Workflow** - For Swift projects with linting, building, and testing
3. **Semantic Release Workflow** - For source releases using Semantic Release
4. **NPM Release Workflow** - For releasing packages to npm or GitHub Packages
4. **Dead Links Workflow** - For checking dead URLs and image links
5. **Drizzle ORM Workflow** - For database migrations and schema checks
6. **Playwright Visual Regression Workflow** - Compares route screenshots with approved baselines
7. **Lighthouse CI Workflow** - Builds a project and runs Lighthouse CI for pull requests and manual runs

### Security Workflows
5. **Trivy Security Scan** - Reusable workflow for vulnerability, secret, and misconfiguration scanning
6. **Security Scan** - Combined security scanning with SARIF upload to GitHub Security tab

### Infrastructure Workflows
7. **Terraform Quality Checks** - For Terraform projects with fmt, validate, and plan
8. **Auto-merge Dependabot PR Workflow** - For automated Dependabot PR management
9. **Hetzner Deployment Workflow** - Reusable workflow for validating, publishing, and deploying containerized applications to Hetzner with Pulumi

## 🚀 Quick Start

### Playwright Visual Regression

Call `.github/workflows/playwright-visual-regression.yml` from a pull request workflow. The workflow installs the requested browser, captures configured routes and viewports, compares them with PNGs in `.visual-baselines` on the pull request base branch, uploads an HTML gallery, and adds a PR summary. It shares browser caching and installation with `playwright-e2e.yml`. See [the Next.js caller example](../examples/visual-regression-nextjs.yml).

Routes can be supplied as newline-separated paths or discovered from a sitemap. Viewports are JSON objects with `name`, `width`, and `height`. Use `mask-selectors` for dynamic regions, `theme` to emulate light or dark mode, and `threshold` / `max-diff-pixels` to tune pixel comparisons. Candidate, baseline, and diff images are in the uploaded artifact. New routes with no baseline, failed navigation, visual differences, and removed routes have separate report statuses.

Baselines are never changed by the pull request workflow. Copy and configure [the approval caller example](../examples/approve-visual-baselines.yml) in the consuming repository, then run it from the default branch. It captures the supplied routes and pushes baseline updates in a separate commit. Review the resulting commit like any other code change. The reusable workflow rejects baseline updates from pull request events and grants write access only to the manual approval job.

Both the pull request and baseline approval callers should use the same Playwright version and fixture setup. The workflow uses the same pinned Ubuntu runner, locale, timezone, device scale, viewport, reduced-motion setting, and font-readiness check for each capture. `auth-setup-command` can create a Playwright storage-state file at `storage-state` from non-secret fixtures.

The comparison job uses read-only repository permissions. No secrets are declared by the reusable workflow; do not pass credentials through command inputs.

### Fly.io review apps

Use [fly-preview.yml](fly-preview.yml) from an `issue_comment` caller to deploy a trusted PR by commenting `@preview`. It acknowledges the comment, deploys the exact PR head, and replies with the preview URL. A configured fixed `app-name` is reused across PRs; a shared `postgres-app` provisions an isolated database per repository.

By default, the workflow validates encrypted root `.env.local` and requires `DOTENV_PRIVATE_KEY_LOCAL` at deployment time. Existing callers retain this behaviour. A self-contained, secrets-free image build can instead set `use-dotenv: false`; the workflow then excludes dotenv files and does not inject the dotenv key. Set `database-build-secret: false` when the database URL is needed only at runtime (the Fly secret is still staged).

For a monorepo with a custom preview Dockerfile and deployment config:

```yaml
jobs:
  preview:
    uses: victory-sokolov/github-actions/.github/workflows/fly-preview.yml@main
    with:
      org: ${{ vars.FLY_PREVIEW_ORG }}
      app-name: example-preview
      postgres-app: victory-preview-postgres
      use-templates: false
      use-dotenv: false
      database-build-secret: false
    secrets:
      FLY_API_TOKEN: ${{ secrets.FLY_API_TOKEN }}
```

With `use-templates: false`, supply `Dockerfile.preview`, `Dockerfile.preview.dockerignore`, and the selected Fly config. Use a dedicated preview application; opting out of dotenv does not delete secrets from a pre-existing Fly app. Keep external integrations disabled or configure preview-only credentials.

### Template synchronization

Use [template-sync.yml](template-sync.yml) for pinned, review-only upstream template updates. See the [manifest, GitHub App setup, conflict policy and Expo/Fastify caller](../actions/template-sync/README.md). Dry run is the default; apply mode opens or updates an App-owned review PR and never merges it.

### Node.js CI Workflow

Add this to your `.github/workflows/ci.yml` file:

```yaml
name: CI

on:
  push:
    branches: [main, master]
  pull_request:
    branches: [main, master]

jobs:
  ci:
    uses: victory-sokolov/github-actions/.github/workflows/node-ci.yml@main
    with:
      package-manager: 'pnpm'  # or 'bun'
```

### Lighthouse CI Workflow

This workflow is reusable only (`workflow_call`). Call `.github/workflows/lighthouse.yml` from a pull-request and/or manual workflow in the consuming project. It does not run on pull requests in the shared GitHub Actions repository. It checks out the PR head (or the selected commit for a manual run), installs Bun dependencies using the repository's `.nvmrc` and project-declared Bun version, builds the project, and runs `bunx lhci autorun`. The caller controls the pull-request branches and event types; the optional secrets are passed through to the Lighthouse job.

```yaml
name: Lighthouse CI

on:
  workflow_dispatch:
  pull_request:
    branches: [main, master]
    types: [opened, reopened, synchronize, labeled]

jobs:
  lighthouseci:
    uses: victory-sokolov/github-actions/.github/workflows/lighthouse.yml@main
    secrets:
      DOTENV_PRIVATE_KEY: ${{ secrets.DOTENV_PRIVATE_KEY }}
      LHCI_GITHUB_APP_TOKEN: ${{ secrets.LHCI_GITHUB_APP_TOKEN }}
```

### Auto-merge Dependabot PR Workflow

Add this to your `.github/workflows/auto-merge-dependabot.yml` file:

```yaml
name: Auto-merge Dependabot PR

on:
  pull_request_target:
    types: [opened, synchronize]

jobs:
  auto-merge-dependabot:
    permissions:
      contents: write
      pull-requests: write
    uses: victory-sokolov/github-actions/.github/workflows/dependabot.yml@main
    with:
      auto-merge-github-actions: true
```

### Hetzner Deployment Workflow

Add this to your `.github/workflows/deploy.yml` file:

```yaml
name: Deploy

on:
  workflow_dispatch:

jobs:
  deploy:
    uses: victory-sokolov/github-actions/.github/workflows/deploy.yml@main
    with:
      dockerfile_path: apps/server/Dockerfile
      docker_build_context: .
      docker_target: production
      deploy_working_directory: infra
      pulumi_stack: prod
    secrets:
      pulumi_config_passphrase: ${{ secrets.PULUMI_CONFIG_PASSPHRASE }}
      pulumi_backend_url: ${{ secrets.PULUMI_BACKEND_URL }}
      r2_access_key_id: ${{ secrets.R2_ACCESS_KEY_ID }}
      r2_secret_access_key: ${{ secrets.R2_SECRET_ACCESS_KEY }}
      r2_endpoint: ${{ secrets.R2_ENDPOINT }}
      hetzner_token: ${{ secrets.HETZNER_TOKEN }}
      ssh_public_key: ${{ secrets.SSH_PUBLIC_KEY }}
      ssh_private_key: ${{ secrets.SSH_PRIVATE_KEY }}
      ghcr_token: ${{ secrets.GITHUB_TOKEN }}
```

Leave `image_tag` empty to build, validate, publish, and deploy `sha-<commit SHA>`. Set `image_tag` to deploy an already published image instead. The workflow runs its built-in smoke-test script and installs deployment dependencies with `bun install`; configure the smoke-test container and env-file inputs, `publish_platforms`, or the Pulumi config keys as needed.

## 📋 Node.js CI Workflow Details

The Node.js CI workflow automatically runs the following steps:

### 1. **Environment Setup**
- Checks out your repository
- Reads Node.js version from `.nvmrc` (falls back to Node.js 24 if not found)
- Sets up the specified package manager (bun or pnpm)
- Installs dependencies with frozen lockfile

### 2. **Code Quality Checks**
- **Linting**: Runs `pnpm lint` or `bun run lint`
- **Format Checking**: Runs `pnpm format:check` (pnpm only)
- **Unused Code Detection**: Runs `pnpm knip` (pnpm only)
- **Type Checking**: Runs `pnpm typecheck` or `bun run typecheck`
- **Duplicate Code Detection**: Runs `bunx jscpd src/ lib/` (bun only)

### 3. **Testing**
- Runs tests with coverage: `pnpm test --coverage` or `bun test --coverage`
- Uploads coverage reports as GitHub artifacts

### 4. **Build**
- Builds your project: `pnpm build` or `bun run build`
- Uploads build artifacts (dist/, build/, .next/, out/)

### 5. **Security**
- Runs security audit: `pnpm audit --audit-level=moderate` or `bun pm audit --moderate`

## 🤖 Auto-merge Dependabot PR Workflow

Automatically approves and merges Dependabot PRs based on configurable criteria.

### 🔧 Configuration Options

| Input | Description | Default | Required |
|-------|-------------|---------|----------|
| `merge-strategy` | Merge strategy: `merge`, `squash`, or `rebase` | `merge` | No |
| `require-approval` | Whether to approve the PR before merging | `true` | No |
| `auto-merge-dev-deps` | Only auto-merge dev dependencies | `true` | No |
| `auto-merge-github-actions` | Also auto-merge GitHub Actions updates with the default `dependabot/github_actions/` branch prefix | `false` | No |
| `dependabot-actor` | Expected PR author and GitHub event actor | `dependabot[bot]` | No |
| `github-token` | GitHub token for PR operations | `${{ github.token }}` | No |

### 📋 Usage Examples

#### Basic Usage
```yaml
jobs:
  auto-merge-dependabot:
    uses: victory-sokolov/github-actions/.github/workflows/dependabot.yml@main
```

#### Advanced Configuration
```yaml
jobs:
  auto-merge-dependabot:
    uses: victory-sokolov/github-actions/.github/workflows/dependabot.yml@main
    with:
      merge-strategy: 'squash'
      require-approval: true
      auto-merge-dev-deps: false  # Merge all dependency updates
    secrets:
      github-token: ${{ secrets.GITHUB_TOKEN }}
```

#### Production Repository (More Restrictive)
```yaml
jobs:
  auto-merge-dependabot:
    uses: victory-sokolov/github-actions/.github/workflows/dependabot.yml@main
    with:
      merge-strategy: 'merge'
      require-approval: true
      auto-merge-dev-deps: true  # Only dev dependencies
```

### 🔒 Required Permissions

The workflow requires these permissions:
```yaml
permissions:
  contents: write
  pull-requests: write
```

### 🎯 How It Works

1. **Actor Check**: Verifies Dependabot authored the PR and triggered the event
2. **Approval**: Optionally approves the PR (if `require-approval: true`)
3. **Filtering**: Matches `deps-dev` PR titles by default and includes GitHub Actions updates when enabled
4. **Auto-merge**: Enables auto-merge with specified strategy

### ⚠️ Important Notes

- The workflow uses `pull_request_target` event for proper token permissions
- Auto-merge must be enabled in repository settings
- The workflow will only merge if all required checks pass
- Consider using branch protection rules for additional safety

## 🏗️ Swift CI Workflow

Use the same reusable workflow for Xcode projects and Swift Package Manager packages. Existing Xcode callers default to `build_system: xcode` and retain their current lint, build and test jobs.

### Configuration Options

| Input | Description | Default |
|-------|-------------|---------|
| `project_name` | Xcode project/scheme or Swift package name (required) | — |
| `build_system` | `xcode` or `swiftpm` | `xcode` |
| `package_path` | Directory containing Package.swift (SwiftPM only) | `.` |
| `runner` | Runner with the required Swift toolchain | `macos-26` |
| `run_build` | Build the project/package | `true` |
| `run_unit_tests` | Run unit tests | `true` |
| `run_ui_tests` | Xcode UI tests; not supported by SwiftPM | `false` |
| `platform` | Xcode destination platform | `iOS Simulator` |
| `device` | Xcode simulator device | `iPhone 17` |
| `use_workspace` | Build an Xcode workspace instead of a project | `false` |
| `test_target_name` | Custom Xcode unit test target | `{project_name}Tests` |
| `ui_test_target_name` | Custom Xcode UI test target | `{project_name}UITests` |

### Xcode caller

```yaml
name: Swift CI

on:
  push:
    branches: [main, master]
  pull_request:

jobs:
  swift-ci:
    uses: victory-sokolov/github-actions/.github/workflows/swift.yml@main
    with:
      project_name: MyApp
```

### SwiftPM caller

```yaml
name: Swift CI

on:
  push:
    branches: [main]
  pull_request:

jobs:
  swift-ci:
    uses: victory-sokolov/github-actions/.github/workflows/swift.yml@main
    with:
      project_name: MyPackage
      build_system: swiftpm
```

SwiftPM runs `swift build` and `swift test` in the same job, sharing incremental build output. Set `run_build: false` for a test-only job, `run_unit_tests: false` for build-only, or `package_path` for a nested package. The runner must already provide the Swift toolchain; use macOS for Apple frameworks. SwiftPM does not install Xcode-specific linters, formatters, simulator tooling or Node.js, and rejects UI-test requests. App bundle creation, signing and artifact uploads remain in the consuming application's workflow since those are application-specific.

## 🚀 Semantic Release Workflow

Call `.github/workflows/semantic-release.yml` for source-only releases that use the project's Semantic Release configuration. The caller defines the triggers and grants `contents`, `issues`, `pull-requests`, and `id-token` write permissions. The reusable workflow checks out full history, installs dependencies with cache, and runs the project's `release` script.

```yaml
name: Release

on:
  push:
    tags:
      - 'v*'
  workflow_dispatch:

permissions:
  contents: write
  issues: write
  pull-requests: write
  id-token: write

jobs:
  release:
    permissions:
      contents: write
      issues: write
      pull-requests: write
      id-token: write
    uses: victory-sokolov/github-actions/.github/workflows/semantic-release.yml@main
    with:
      package-manager: bun
```

Optional inputs are `working-directory`, `node-version`, `bun-version`, and `release-command`. Node.js resolves from `node-version`, then `.nvmrc`, then `24`.

## 🚀 NPM Release Action

The NPM Release action supports Semantic Release and publication of a version declared in package.json to npm or GitHub Packages. Use `working-directory` to build and publish a monorepo package while installing dependencies from the root lockfile. See the [npm-release action guide](../actions/npm-release/README.md) for mode selection, tokens, and migration from the earlier follow-up publish.

### 📋 Usage Examples

#### Release to npm Registry

```yaml
name: Release

on:
  workflow_run:
    workflows: ['CI']
    types:
      - completed
    branches:
      - main

jobs:
  release:
    if: github.event.workflow_run.conclusion == 'success'
    runs-on: ubuntu-latest
    permissions:
      contents: write
      issues: write
      pull-requests: write
      id-token: write
    steps:
      - uses: victory-sokolov/github-actions/.github/actions/npm-release@main
        with:
          package-manager: npm
          registry: npm
```

#### Release to GitHub Packages

```yaml
name: Release

on:
  workflow_dispatch:

jobs:
  release:
    runs-on: ubuntu-latest
    permissions:
      contents: write
      issues: write
      pull-requests: write
      packages: write
    steps:
      - uses: victory-sokolov/github-actions/.github/actions/npm-release@main
        with:
          package-manager: bun
          node-version: '24'
          registry: github
          package-scope: '@victory-sokolov'
        env:
          NPM_TOKEN: ${{ secrets.NPM_TOKEN }}
```

### 🎯 How It Works

1. **Setup**: Installs dependencies using the `node-deps-cache` action
2. **Build**: Runs the build step (npm packages without a build script skip it)
3. **Semantic Release**: Creates release with semantic-release
4. **Publish**: Semantic Release publishes through the configured plugins by default. Action-managed publishing checks the exact version before upload.

### 🔒 Required Permissions

For GitHub Packages:
```yaml
permissions:
  contents: write
  issues: write
  pull-requests: write
  packages: write
```

### ⚠️ Requirements

- `semantic-release` configured in your project
- For npm, configure trusted publishing for the calling workflow and grant `id-token: write`. Use `npm-auth: token` and pass `NPM_TOKEN` only during migration. Set public access in your publishing configuration for publicly installable scoped packages.
- Your `package.json` must have the correct scope for GitHub Packages

## 📋 Drizzle ORM Workflow Details

The Drizzle ORM workflow runs database migrations, schema checks, and verification using drizzle-kit with a built-in PostgreSQL service.

### 🔧 Configuration Options

| Input | Description | Default | Required |
|-------|-------------|---------|----------|
| `database-url` | External PostgreSQL connection URL | - | No |
| `skip-check` | Skip `drizzle-kit check` step | `false` | No |
| `skip-push` | Skip `drizzle-kit push` step | `false` | No |
| `skip-migration` | Skip `drizzle-kit migrate` step | `false` | No |
| `skip-generate` | Skip `drizzle-kit generate --dry-run` step | `false` | No |
| `migration-table-name` | Custom migration table name | `__drizzle_migrations` | No |
| `working-directory` | Directory to run commands in | `.` | No |
| `bun-version` | Bun version to use | `1` | No |

### 📋 Usage Example

```yaml
name: Drizzle CI

on:
  push:
    branches: [main, master]
  pull_request:
    branches: [main, master]

jobs:
  drizzle:
    uses: victory-sokolov/github-actions/.github/workflows/drizzle.yml@main
    with:
      working-directory: ./db
```

### 🎯 What It Does

1. **PostgreSQL Service**: Starts a PostgreSQL 16.4 container on port 5431
2. **Drizzle Kit Check**: Validates schema matches the database
3. **Drizzle Kit Push**: Syncs schema changes to the database
4. **Drizzle Kit Migrate**: Runs pending migrations
5. **Verify (dry-run)**: Runs `drizzle-kit generate --dry-run` to verify schema

### 🔒 Default Environment Variables

The workflow uses these default values (matching the postgres-service workflow):

- `PGHOST`: `localhost`
- `PGPORT`: `5431`
- `POSTGRES_DB`: `blog`
- `POSTGRES_USER`: `user`
- `POSTGRES_PASSWORD`: `securepassword`

### ⚠️ Requirements

- Drizzle Kit must be installed in your project (`drizzle-kit` as dependency or devDependency)
- Your `drizzle.config.ts` should be configured to read from `DATABASE_URL` environment variable

### Using External Database

To use an external PostgreSQL database instead of the built-in service:

```yaml
jobs:
  drizzle:
    uses: victory-sokolov/github-actions/.github/workflows/drizzle.yml@main
    with:
      database-url: ${{ secrets.DATABASE_URL }}
      working-directory: ./db
```

### Skipping Specific Steps

```yaml
jobs:
  drizzle:
    uses: victory-sokolov/github-actions/.github/workflows/drizzle.yml@main
    with:
      skip-check: true
      skip-push: true
      working-directory: ./db
```

## 📦 Package Manager Examples

### Using pnpm
```yaml
jobs:
  ci:
    uses: victory-sokolov/github-actions/.github/workflows/node-ci.yml@main
    with:
      package-manager: 'pnpm'
```

### Using bun
```yaml
jobs:
  ci:
    uses: victory-sokolov/github-actions/.github/workflows/node-ci.yml@main
    with:
      package-manager: 'bun'
```

### Use Bun as the CI runtime

The package manager and JavaScript runtime are separate settings. Existing callers continue to use Node by default, even with Bun as package manager.

```yaml
jobs:
  ci:
    uses: victory-sokolov/github-actions/.github/workflows/node-ci.yml@main
    with:
      package-manager: bun
      runtime: bun
```

The same `runtime: bun` input is available on `nextjs.yml` and the dependency setup composite. With `package-manager: auto`, Bun runtime requires a detected Bun lockfile; npm/pnpm combinations fail early. The Bun version is resolved from the existing project settings. Node setup and .nvmrc resolution are skipped. A job-scoped `node` alias points to Bun so nested commands and shebangs use Bun; this does not remove GitHub's bundled Node runtime for third-party actions. Do not mix Node and Bun project runtime setup in the same job; use separate jobs instead.

For direct composition (e.g. Nexus Hub), select the runtime once during dependency setup:

```yaml
- uses: victory-sokolov/github-actions/.github/actions/node-deps-cache@main
  with:
    package-manager: bun
    runtime: bun
- uses: victory-sokolov/github-actions/.github/actions/turbo@main
  with:
    package-manager: bun
```

The task and Turbo actions inherit the selected runtime, or accept an explicit `runtime` input. The existing lint, formatting, build, typecheck, test and audit scripts remain unchanged. GitHub Packages registry setup preserves the scope and references `NODE_AUTH_TOKEN` without writing the secret. Release-specific workflows and mixed independent-project CI remain unchanged.

## 🔧 Requirements

### For Node.js CI
Your project should have these scripts in `package.json`:

#### For pnpm projects:
```json
{
  "scripts": {
    "lint": "your-lint-command",
    "format:check": "your-format-check-command",
    "knip": "knip",
    "typecheck": "your-typecheck-command",
    "test": "your-test-command",
    "build": "your-build-command"
  }
}
```

#### For bun projects:
```json
{
  "scripts": {
    "lint": "your-lint-command",
    "typecheck": "your-typecheck-command",
    "test": "your-test-command",
    "build": "your-build-command"
  },
  "devDependencies": {
    "jscpd": "^3.x.x"
  }
}
```

### For Auto-merge Dependabot
- Repository must have auto-merge enabled in settings
- Dependabot must be configured for the repository
- Consider using branch protection rules

## 📁 Artifacts

The Node.js CI workflow uploads two types of artifacts:

1. **Coverage Reports**: Available in the Actions tab under "coverage-report-{package-manager}"
2. **Build Artifacts**: Available in the Actions tab under "build-artifacts-{package-manager}"

## 🔄 Workflow Triggers

### Node.js CI
- Push to `main` or `master` branches
- Pull requests to `main` or `master` branches
- Manual workflow dispatch

### Auto-merge Dependabot PR
- Pull request events from Dependabot
- Manual workflow dispatch (if configured)


### Cloudflare Workers production deployment

Use `cloudflare-workers-deploy.yml` for Bun applications targeting Workers (not Pages). It installs frozen dependencies, builds, then deploys with Wrangler 4. The caller must trigger on pushes to `main` or manual dispatch on `main`, supply `project-name`, and explicitly pass `CLOUDFLARE_API_TOKEN` (Workers Scripts Edit) and `CLOUDFLARE_ACCOUNT_ID`. Optionally set `working-directory` and `config` (relative to that directory); omit `config` for framework-generated Wrangler config discovery. Production deployments are serialized per repository and Worker. PR previews remain a separate workflow.

## Expo mobile workflows

Three reusable workflows support both root-level Expo apps and monorepos:

| Workflow | Purpose |
| --- | --- |
| `expo-ci.yml` | Credential-free frozen Bun install, Expo Doctor, typecheck, lint, unit tests and formatting |
| `expo-maestro.yml` | Android release APK smoke test on an emulator without store signing credentials |
| `expo-release.yml` | Validated cloud preview/production builds, optional store submission and fingerprint-compatible OTA updates |

For a root app call `expo-ci.yml` with `app_directory: .` and `install_directory: .`.
The app directory defaults to `apps/mobile` for existing monorepos. All apps
must expose the standard package.json scripts: `doctor`, `typecheck`,
`format:check`, `lint`, and `test`.
The old `build_type` input is retained solely to fail clearly for legacy build
requests. Migrate cloud/local build callers to the release workflow or run local
EAS builds separately; validation never needs Expo credentials.

Release callers must also expose a `release:check` package.json script for
application-specific configuration validation. For release callers, use a
workflow_dispatch trigger, pass the selected operation
(build/update), profile (preview, preview:device, production), platform and
submit flag. Only the repository's default branch may release. Production also
requires the exact confirmation RELEASE. Optional `run_smoke: true` and
`app_id` gate release on native smoke tests.

Create separate GitHub Environments named preview and production. Put the
appropriate EXPO_TOKEN in each environment (not in repository-wide secrets),
restrict deployment branches to the default branch, and configure required
reviewers and prevent self-review on production where supported. Only after
setting these controls, set the production environment variable
EXPO_PRODUCTION_READY=true. The marker does not itself configure or verify
reviewers. Never pass secrets: inherit to PR validation. EAS build signing
credentials and store submission credentials must be provisioned separately
in EAS. The workflow never runs submission on PRs and never submits the
"latest" unrelated build: auto-submission is attached to the requested build.

Set up EAS environments and project identifiers in the consumer repository.
For OTA, configure Expo Updates with the fingerprint runtime policy and matching
preview/production channels. The release workflow checks for a finished native
build with the computed fingerprint and runtime on every selected platform
before publishing. If no compatible build exists, build a new binary first.
Use the same EAS environment for build and update. The job summary and release
artifact record the commit/build identifiers without publishing credentials.

Pin caller uses references to a reviewed commit SHA or approved release tag.
