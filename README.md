# Git Hooks
Git hooks collection

## Available Git Hooks

This repository contains various Git hooks that can be used to enforce development practices and automate tasks.
Update interactively Git actions: `npx actions-up --include-branches -y`

### Client-Side Hooks

#### `pre-commit`
- **Purpose**: Prevents accidental commits to protected branches and detects debug code.
- **Features**:
  - Blocks commits directly to the `master` branch
  - Scans for `!nocommit` comments in commit messages and aborts if found
- **Usage**: Copy to `.git/hooks/pre-commit` and make executable

#### `pre-push`
- **Purpose**: Prevents pushing to protected branches.
- **Features**:
  - Blocks pushes to `master` or `develop` branches
- **Usage**: Copy to `.git/hooks/pre-push` and make executable

### Server-Side Hooks

#### `post_merge_hook.sh`
- **Purpose**: Handles post-merge operations for specific project types.
- **Features**:
  - Warns about changes to `composer.lock` or `parameters.yml.dist`
  - Automatically runs `composer install` if lock files changed
  - Warns about new Doctrine migrations
- **Usage**: Copy to `.git/hooks/post-merge` and make executable

### Husky Hooks

#### `husky/post-merge`
- **Purpose**: Manages Node.js dependencies after merges.
- **Features**:
  - Detects changes to `package-lock.json` files (supports mono-repos)
  - Automatically runs `npm install` in affected directories
- **Usage**: Used with Husky for Git hooks management

### Lefthook Hooks

#### `lefthook/lefthook.yml`
- **Purpose**: Reusable lefthook configuration for Node.js/Bun projects
- **Usage**: See [hooks/lefthook/README.md](hooks/lefthook/README.md)

## Dependency updates

Use the [reusable Renovate workflow](.github/workflows/renovate.md) for Node.js, Bun, Python runtime and package updates. Dependabot manages GitHub Actions references.

## GitHub Actions Workflows

This repository provides reusable GitHub Actions workflows for common CI/CD tasks.

### Reusable Workflows

#### `node-ci.yml`
- **Purpose**: Comprehensive CI pipeline for Node.js projects
- **Features**:
  - Supports Bun, pnpm, npm, and lockfile-based package manager detection
  - Environment setup with Node.js version detection
  - Code quality checks (linting, formatting, type checking)
  - Testing with coverage reports
  - Optional build and coverage artifact upload
  - Security auditing
- **Inputs**: `package-manager` (bun, pnpm, npm, auto)

#### `python-ci.yml`
- **Purpose**: Comprehensive CI pipeline for Python projects managed with uv or requirements files
- **Features**:
  - Supports projects in a `working-directory`
  - Runs typos, ruff lint and formatting checks, and pytest with coverage upload
- **Inputs**: `working-directory`, `python-version`, `uv-version`, `allow-test-failure`

#### `python-lint.yml`
- **Purpose**: Lightweight ruff lint and format check without syncing project dependencies
- **Inputs**: `working-directory`, `lint-path`, `ruff-version`

```yaml
name: Python Lint

on:
  pull_request:

jobs:
  lint:
    uses: victory-sokolov/github-actions/.github/workflows/python-lint.yml@main
    with:
      working-directory: python
      lint-path: .
      ruff-version: '0.1.15'
```

#### `semantic-release.yml`
- **Purpose**: Run a project's Semantic Release workflow (tags, GitHub releases, changelog commits)
- **Features**:
  - Checks out full history and installs dependencies with cache
  - Resolves Node.js from input, `.nvmrc`, then `24`
  - Runs the project's `release` script (`bun`, `pnpm`, or `npm`) or a custom command
  - Supports monorepos through `working-directory`
- **Inputs**: `working-directory`, `package-manager`, `node-version`, `bun-version`, `release-command`
- **Permissions**: caller must grant `contents: write`, `issues: write`, `pull-requests: write`, and `id-token: write`
- **Usage Example**:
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

#### `playwright-e2e.yml`
- **Purpose**: Run Playwright end-to-end tests
- **Features**:
  - Node.js environment setup
  - Browser installation from the project’s locked Playwright version
  - Configurable test commands
  - Test report artifact upload
- **Inputs**: `node-version`, `playwright-version` (optional version check), `browser`, `cache-browsers`, `test-command`, `package-manager`, `working-directory`
- **Browser caching**: Defaults to off. To measure it on your runners, compare the browser setup duration with `cache-browsers: false` and two runs with `cache-browsers: true` so one can restore a warm cache.
- **Usage Example**:
  ```yaml
  jobs:
    e2e-tests:
      uses: your-org/github-actions/.github/workflows/playwright-e2e.yml@main
      with:
        node-version: '20'
        package-manager: npm
        browser: chromium
        test-command: 'npm run test:e2e'
        working-directory: './e2e'
  ```

#### `playwright-visual-regression.yml`
- **Purpose**: Capture and compare Playwright screenshots on pull requests
- **Features**: Configurable routes or sitemap, desktop/mobile viewports, browser, theme, masks, pixel thresholds, HTML gallery, and PR summary
- **Baselines**: Reads approved PNGs from `.visual-baselines` on the PR base branch; PR runs never update them
- **Approval**: Copy [the manual approval caller example](.github/examples/approve-visual-baselines.yml) into the consuming repository and run it from the default branch to create or refresh baseline images
- **Example**: [Next.js caller workflow](.github/examples/visual-regression-nextjs.yml)

#### `dependabot.yml` (Auto-merge Dependabot PR)
- **Purpose**: Automatically merges Dependabot pull requests
- **Features**:
  - Configurable merge strategies (merge, squash, rebase)
  - Optional PR approval
  - Filtering for dev dependencies only
- **Inputs**: `merge-strategy`, `require-approval`, `auto-merge-dev-deps`

#### `nextjs.yml`

Builds and validates a Next.js app with npm, pnpm, or Bun. `working-directory` defaults to the repository root and determines where the workflow installs dependencies, caches `.next/cache`, and collects build artifacts. The artifact includes generated output from `dist`, `build`, `.next`, and `out` when present. The Node version defaults to `24` and the package manager defaults to `bun`.

Set `parallel-checks: true` to run React Doctor on a separate runner when it can run without build output or generated files. Sequential validation is the default to minimize runner minutes. The reusable workflow cancels superseded PR runs. Callers can define separate concurrency for release promotion.

The following optional switches preserve existing defaults:

| Input | Default | Purpose |
| --- | --- | --- |
| `cache-dependencies` | `true` | Disable package-manager caching when cold installation is faster. Applies to Bun, npm and pnpm. |
| `cache-nextjs` | `true` | Disable `.next/cache` restore/save when it costs more than rebuilding. |
| `upload-build-artifacts` | `true` | Disable generated output uploads when no downstream consumer needs them. |
| `run-react-doctor` | `true` | Set false if another required check already runs the doctor script. |
| `run-accessibility-tests` | `true` | Run the advisory `test:a11y` script only if declared. |
| `aggregate-check` | `true` | Preserve the `build-and-export` required check. Set false for a single-runner workflow after making the actual `Next.js (build)` result required instead. Parallel validation always aggregates. |

Benchmark cache timings per repository before disabling them. Do not upload artifacts or cache build data that may contain sensitive environment-specific output.

Run the app's regular test suite through `node-ci.yml` for compatible Bun or pnpm projects, or through a caller-owned job. The Next.js workflow runs `test:a11y` after the build as an advisory check if the script exists. An enabled React Doctor check remains required.

```yaml
jobs:
  nextjs:
    uses: victory-sokolov/github-actions/.github/workflows/nextjs.yml@main
    with:
      package-manager: bun
      working-directory: apps/web
      cache-dependencies: false
      cache-nextjs: false
      upload-build-artifacts: false
      aggregate-check: false
```

#### `swift.yml`
- **Purpose**: Swift code linting, building, and testing
- **Features**:
  - Installs SwiftLint and SwiftFormat
  - Runs linting with SwiftLint
  - Checks code formatting with SwiftFormat
  - Runs concurrency pattern checks
  - Builds Swift projects with `swift build`
  - Runs tests with `swift test`
- **Inputs**: None
- **Usage Example**:
  ```yaml
  jobs:
    swift-ci:
      uses: your-org/github-actions/.github/workflows/swift.yml@main
  ```

#### `dead-links.yml`
- **Purpose**: Checks Markdown/HTML dead URLs and image links
- **Features**:
  - Validates links with Lychee
  - Supports custom file globs through workflow inputs
- **Inputs**: `files` (optional, defaults to `./**/*.md ./**/*.html`)
- **Usage Example**:
  ```yaml
  jobs:
    links:
      uses: your-org/github-actions/.github/workflows/dead-links.yml@main
  ```

### Repository CI policy

- Workflow linting and script tests run for workflow, action, script and root dependency changes. The Bun, pnpm and npm smoke matrix runs only for changes to the shared Node.js CI actions, their workflows, smoke-test logic, or root dependencies. Manual dispatch and unavailable comparison history run the full matrix.
- The DockerHub publishing workflow is retained with its existing path and push/manual triggers. Its job skips automatic pushes in this workflow-library repository only; consumers and manual dispatch retain their existing behavior.
- CodeQL initialization and analysis use the same pinned revision and Dependabot updates them as a group.
- Gitleaks scans pull requests, pushes to main/master, daily schedules and manual dispatch. Feature branches are scanned when a PR is opened or updated, not on both the push and PR event.
- Semgrep cancels superseded runs for the same PR or ref. Security checks remain enabled.

### Example/Template Workflows

#### `code-review.yml`
- **Purpose**: Automated code review using ReviewDog
- **Trigger**: Manual dispatch

#### `codeql.yml`
- **Purpose**: Security analysis with GitHub CodeQL
- **Trigger**: Push/PR to main branch

#### `create-tag-from-version-txt.yml`
- **Purpose**: Creates Git tags from VERSION.txt file changes
- **Trigger**: Workflow dispatch or successful CI on master

#### `lighthouse.yml`
- **Purpose**: Performance testing with Lighthouse CI
- **Trigger**: Reusable workflow (`workflow_call`) only; consuming repositories define PR and manual triggers

#### `merge-schedule.yml`
- **Purpose**: Scheduled merging of pull requests
- **Trigger**: PRs with a `/schedule` command, including edits that remove an existing command (with optional cron schedule)

#### `npm-release` (Action)
- **Purpose**: Automated private NPM package releases
- **Trigger**: After successful CI workflow

#### `postgres-service.yml`
- **Purpose**: CI with PostgreSQL service
- **Trigger**: Manual dispatch only; this demo does not start a database for unrelated PRs

#### `selenium.yml`
- **Purpose**: End-to-end testing with Selenium
- **Trigger**: Manual dispatch

#### `terraform.yml`
- **Purpose**: Terraform code quality checks
- **Trigger**: Push to non-main branches or workflow call

## GitHub Actions

### Composite Actions

#### `python-poetry`
- **Purpose**: Sets up Python environment with Poetry
- **Features**:
  - Installs Python 3.12.5 and Poetry 1.8.3 by default
  - Validates pyproject.toml
  - Caches virtual environment
  - Installs dependencies
- **Usage**: After checkout, call `victory-sokolov/github-actions/.github/actions/python-poetry@<commit-sha>` in a workflow step.

### Cloudflare PR previews

#### 1. Configure Cloudflare once

1. Sign in to [Cloudflare](https://dash.cloudflare.com/) using a dedicated preview-only account.
2. Open **Workers & Pages** and register a workers.dev subdomain if necessary. Record the subdomain.
3. Copy the **Account ID** from the account overview or Workers & Pages account details (not the Zone ID).
4. Open [API Tokens](https://dash.cloudflare.com/profile/api-tokens) → Create Token → Create Custom Token.
5. Name it `github-pr-previews`. Set **Account → Workers Scripts → Edit** (Write) and restrict Account Resources to the preview account.
6. Create the token and save it securely. Never commit it or use a production account token. Additional resource permissions may be needed for app-specific bindings.

See [API token documentation](https://developers.cloudflare.com/fundamentals/api/get-started/create-token/) and [workers.dev setup](https://developers.cloudflare.com/workers/configuration/routing/workers-dev/).

#### 2. Configure credentials for each consuming repository

Navigate to Settings → Secrets and variables → Actions → New repository secret.

| Secret | Required | Value |
| --- | --- | --- |
| CLOUDFLARE_API_TOKEN | Yes | Token from step 1 |
| CLOUDFLARE_ACCOUNT_ID | Yes | Preview account ID |
| PREVIEW_BUILD_ENV | App-dependent | Multiline dotenv content |
| PREVIEW_RUNTIME_ENV | App-dependent | JSON object with string values |

Alternatively use GitHub CLI:

```bash
gh auth login
REPO=your-owner/your-repository
gh secret set CLOUDFLARE_API_TOKEN --repo "$REPO"
gh secret set CLOUDFLARE_ACCOUNT_ID --repo "$REPO"
# Optional, from files stored securely outside the repository:
gh secret set PREVIEW_BUILD_ENV --repo "$REPO" < /secure/path/preview-build.env
gh secret set PREVIEW_RUNTIME_ENV --repo "$REPO" < /secure/path/preview-runtime.json
gh secret list --repo "$REPO"
```

The first two commands prompt for values. Repeat for each repository; no Cloudflare GitHub App connection or per-Worker UI setup is necessary. Never include secret values in command arguments, logs or Git.

Example build dotenv:

```dotenv
DATABASE_URL=postgresql://preview_user:REPLACE@preview-db.example.com/preview
APP_SECRET=REPLACE_WITH_PREVIEW_SECRET
```

Example runtime JSON:

```json
{
  "DATABASE_URL": "postgresql://preview_user:REPLACE@preview-db.example.com/preview",
  "APP_SECRET": "REPLACE_WITH_PREVIEW_SECRET"
}
```

Build dotenv is written to .env.production.local during build; runtime JSON is passed to Wrangler. Use separate preview credentials and synthetic data. Public client variables may be embedded in the bundle and must not contain secrets. Omit unused optional values if the app rejects empty strings.

#### 3. Prepare the project

Commit a preview-only Wrangler configuration, for example wrangler.preview.jsonc:

```json
{
  "name": "preview-my-project",
  "main": "dist/worker.js",
  "compatibility_date": "2026-12-01",
  "compatibility_flags": ["nodejs_compat"],
  "workers_dev": true
}
```

Adjust the entry point, assets and compatibility flags for your framework. For Next.js, install compatible OpenNext and Wrangler versions with Bun, commit the lockfile and configure OpenNext using the [Next.js guide](https://developers.cloudflare.com/workers/framework-guides/web-apps/nextjs/). Never include production routes, domains, triggers or bindings.

#### 4. Add the caller workflow

Create .github/workflows/cloudflare-preview.yml:

```yaml
name: Cloudflare preview
on:
  pull_request:
    types: [opened, synchronize, reopened, labeled, closed]
permissions:
  contents: read
  pull-requests: write
jobs:
  preview:
    uses: victory-sokolov/github-actions/.github/workflows/cloudflare-preview.yml@main
    with:
      project-name: my-project
      working-directory: '.'
      build-command: bun run build
      config: wrangler.preview.jsonc
      preview-label: preview
    secrets:
      CLOUDFLARE_API_TOKEN: ${{ secrets.CLOUDFLARE_API_TOKEN }}
      CLOUDFLARE_ACCOUNT_ID: ${{ secrets.CLOUDFLARE_ACCOUNT_ID }}
      PREVIEW_BUILD_ENV: ${{ secrets.PREVIEW_BUILD_ENV }}
      PREVIEW_RUNTIME_ENV: ${{ secrets.PREVIEW_RUNTIME_ENV }}
```

Use a reviewed immutable commit SHA for reproducibility. The shared workflow must be merged before using main.

| Input | Default | Description |
| --- | --- | --- |
| project-name | Required | Unique lowercase slug, max 41 characters |
| working-directory | . | App and lockfile directory |
| build-command | bun run build | Generates Worker entry point |
| config | wrangler.jsonc | Relative to working directory |
| preview-label | preview | Empty string enables all eligible PRs |

#### 5. Test deployment and cleanup

1. Enable GitHub Actions and allow the reusable workflow and its actions in repository policies.
2. Create the label: `gh label create preview --repo "$REPO" --color 0E8A16` (skip if it exists).
3. Open a trusted same-repository PR and run `gh pr edit PR_NUMBER --repo "$REPO" --add-label preview`.
4. Inspect the Actions job and open the preview URL from the PR comment. The Worker name is preview-<project-name>-pr-<number>.
5. Push another commit and confirm the same preview is updated.
6. Close or merge the PR and confirm the Worker is deleted and the comment updated. Removing the label does not delete it.

#### 6. Troubleshooting and security

- 403: verify account ID, token expiry, account resource scope and Workers Scripts Edit.
- Missing URL: enable workers.dev on the account and in the Wrangler config.
- Build failure: check the frozen Bun lockfile and framework compatibility.
- Runtime failure: verify secrets, database connectivity/TLS, migrations and app origin settings. Database provisioning, migrations and per-PR origins are not automated.
- Missing comment: verify pull-requests write permission and Actions policies.
- Fork and Dependabot PRs are not suitable for secret-backed deployment. Only use trusted same-repository branches. A label is not a security sandbox: PR code can access preview credentials. Do not execute untrusted code using pull_request_target.
- Worker URLs are public unless protected separately; use synthetic data and separate preview credentials. Check free-tier quotas.
- If cleanup fails, delete only the matching preview Worker manually after verifying the PR is closed.

### Fly.io PR previews

The reusable `.github/workflows/fly-preview.yml` workflow deploys a trusted same-repository PR when labeled `preview`, updates it on new commits, and destroys the review app on close. It uses flyctl directly to support both PR and comment events and downloads missing deployment templates from the public dockerfiles repository at runtime. No Dockerfile or Fly TOML needs to be committed to a compatible application.

1. Install flyctl, sign in with `fly auth login`, and create a dedicated preview organization. Review current billing and quotas.
2. Use `fly tokens create org --help` to create a scoped organization token with an appropriate expiry (app-only tokens cannot create review apps).
3. Set repository secret `FLY_API_TOKEN` and variable `FLY_PREVIEW_ORG` to the organization slug. Set the required secret `DOTENV_PRIVATE_KEY_LOCAL` to the matching dotenvx decryption key. Never share production credentials.
4. Ensure the application root has package.json, a Bun lockfile, build and start scripts, and a server listening on 0.0.0.0:3000. The [central Bun Dockerfile and configuration templates](https://github.com/victory-sokolov/dockerfiles/tree/main/node/fly-preview) must be available at the selected revision. No manual copying is needed.
5. Create `.github/workflows/fly-preview.yml` in the consuming repository:

```yaml
name: Fly.io preview

on:
    pull_request:
        types: [opened, reopened, synchronize, labeled, closed]
    issue_comment:
        types: [created]

permissions:
    contents: read
    issues: write
    pull-requests: write

jobs:
    preview:
        uses: victory-sokolov/github-actions/.github/workflows/fly-preview.yml@main
        with:
            org: ${{ vars.FLY_PREVIEW_ORG }}
        secrets:
            FLY_API_TOKEN: ${{ secrets.FLY_API_TOKEN }}
            DOTENV_PRIVATE_KEY_LOCAL: ${{ secrets.DOTENV_PRIVATE_KEY_LOCAL }}
```

The caller requires pull_request events opened, reopened, synchronize, labeled and closed, plus issue_comment created for the command. The `org` input is required; `config` optionally overrides the configuration filename. Forks and Dependabot PRs are excluded. The deployment URL is exposed via the GitHub environment. Comment-triggered runs also post a success URL or failure reply. Removing the label does not delete the app; closing the PR triggers cleanup. Only label trusted branches; the label is not a security sandbox. Use isolated preview data, protect public preview URLs where necessary, and verify deployment and cleanup before broader rollout. The dotenvx key is mounted during builds; dynamic auth origins are not automatically configured.


#### Central templates and overrides

| Input | Default | Description |
| --- | --- | --- |
| org | Required | Fly preview organization slug |
| config | fly.preview.toml | Fly configuration filename at repository root when templates are enabled |
| templates-ref | main | Git revision in victory-sokolov/dockerfiles; prefer a reviewed full commit SHA for reproducibility |
| use-templates | true | Download missing templates; false uses only project-owned files |

On deploy/update, the workflow retrieves Dockerfile, fly.toml and dockerignore.example from node/fly-preview at the selected revision. It writes them as Dockerfile.preview, the selected config filename, and Dockerfile.preview.dockerignore on the runner only. Nothing is committed to the application. Existing regular files at these paths are preserved. When generating the preview ignore file, the workflow appends existing .dockerignore rules and reapplies common credential exclusions. A project-owned Dockerfile.preview.dockerignore is a complete override; audit its contents. The preparation step skips closed PR events so cleanup does not depend on the template server.

For a custom port, region, memory or build/start script, commit only fly.preview.toml with your chosen settings and the default Dockerfile.preview path. For a completely custom Dockerfile and config, set use-templates to false. If a custom config references a different Dockerfile, ensure its ignore rules are correct. Central defaults assume a Bun project at the repository root, not an arbitrary monorepo. The Dockerfile uses Node 24 and latest Bun; floating image tags and main can change over time.

Example override in the caller's with block:

```yaml
with:
    org: ${{ vars.FLY_PREVIEW_ORG }}
    templates-ref: YOUR_REVIEWED_COMMIT_SHA
    config: fly.preview.toml
```

Merge the dockerfiles template changes before enabling the new default workflow. Test with one trusted PR: verify build, deployment URL, auth/database behavior, redeployment and deletion on close. If downloads fail, check the selected revision and network access. Do not put build secrets in Docker build arguments; preview runtime secrets do not automatically become build-time variables.

#### Request a preview with a PR comment

After the caller workflow (including issue_comment trigger and write permissions) is merged to the application's default branch, comment exactly `@preview` on an open PR. The workflow verifies the commenter's repository permission (write, maintain or admin), requires a same-repository PR and excludes Dependabot. It reacts with 👀 once authorized, checks out the PR head SHA rather than the default branch, builds remotely with flyctl, and posts the HTTPS URL and deployment logs. Failed runs post a failure message with logs. Comments on issues, fork PRs, and unauthorized requests are ignored. Only trusted code should be deployed; a collaborator can execute code with preview credentials. No production secrets should be used.

The existing preview label behavior remains unchanged. A comment without the label is a one-off deployment of the current commit; comment again to redeploy after pushing changes, or add the preview label for automatic updates. Closing the PR destroys its Fly app even if it has no label. The app name stays preview-<repository-id>-pr-<number>. The direct flyctl implementation uses the same application name as the prior action and honors the Fly TOML configuration. Dotenvx is mandatory for preview deployments. The command does not provision databases.

Validation checklist: authorized command receives eyes and a URL, unauthorized and fork commands do not deploy, checkout matches PR head, repeat command redeploys the same app, failure posts logs, and closing an unlabeled PR deletes the app. Live deployment has not been tested.

#### Required dotenvx local environment

Map the GitHub secret `DOTENV_PRIVATE_KEY_LOCAL` to the reusable workflow secret of the same name. The root .env.local must be committed, fully encrypted with dotenvx (except its public key and comments), and contain preview-only credentials and remotely reachable services. Plaintext local files are rejected before deployment. The central Dockerfile mounts the key using BuildKit; Fly receives the key as a runtime secret. Do not commit .env.keys, put the key into a build argument, or use production credentials. The nonsecret run ID invalidates the build cache for key-dependent builds. Use explicit dotenvx -f .env.local build/start scripts. This setup requires the updated Dockerfile and an appropriate Dockerfile.preview.dockerignore. The previous bundled secret is no longer supported; update existing callers before switching to this workflow revision. Verify actual decryption, build output (including public client variables), auth origins, database connectivity and cleanup on a test PR. A successful live deployment has not been verified.
