# Git Hooks
Git hooks collection

## Available Git Hooks

This repository contains various Git hooks that can be used to enforce development practices and automate tasks.
Update interactively Git actions: `npx actions-up --include-branches`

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

## GitHub Actions Workflows

This repository provides reusable GitHub Actions workflows for common CI/CD tasks.

### Reusable Workflows

#### `node-ci.yml`
- **Purpose**: Comprehensive CI pipeline for Node.js projects
- **Features**:
  - Supports pnpm and bun package managers
  - Environment setup with Node.js version detection
  - Code quality checks (linting, formatting, type checking)
  - Testing with coverage reports
  - Build process with artifact uploads
  - Security auditing
- **Inputs**: `package-manager` (pnpm/bun)

#### `playwright-e2e.yml`
- **Purpose**: Run Playwright end-to-end tests
- **Features**:
  - Node.js environment setup
  - Automatic Playwright browser installation
  - Configurable test commands
  - Test report artifact upload
- **Inputs**: `node-version`, `playwright-version`, `test-command`, `working-directory`
- **Usage Example**:
  ```yaml
  jobs:
    e2e-tests:
      uses: your-org/github-actions/.github/workflows/playwright-e2e.yml@main
      with:
        node-version: '20'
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

#### `reusable-nextjs.yml`
- **Purpose**: Reusable workflow for building and exporting Next.js applications
- **Features**:
  - Sets up Node.js environment (defaults to latest LTS)
  - Supports npm, pnpm, and bun package managers
  - Installs dependencies with frozen lockfile
  - Builds the Next.js app
  - Runs tests (if available)
  - Exports the app for static deployment
  - Uploads build artifacts
- **Inputs**: `node-version` (optional, defaults to 'lts'), `working-directory` (optional, defaults to '.'), `package-manager` (optional, defaults to 'npm')
- **Usage Example**:
  ```yaml
  jobs:
    build:
      uses: your-org/github-actions/.github/workflows/reusable-nextjs.yml@main
      with:
        node-version: '20'
        package-manager: 'pnpm'
        working-directory: './nextjs-app'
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
- **Trigger**: PR events on main/master

#### `merge-schedule.yml`
- **Purpose**: Scheduled merging of pull requests
- **Trigger**: PR events (with optional cron schedule)

#### `npm-release` (Action)
- **Purpose**: Automated private NPM package releases
- **Trigger**: After successful CI workflow

#### `postgres-service.yml`
- **Purpose**: CI with PostgreSQL service
- **Trigger**: Manual dispatch (can be configured for push/PR)

#### `selenium.yml`
- **Purpose**: End-to-end testing with Selenium
- **Trigger**: Manual dispatch

#### `terraform.yml`
- **Purpose**: Terraform code quality checks
- **Trigger**: Push to non-main branches or workflow call

## GitHub Actions

### Composite Actions

#### `python-poetry.yml`
- **Purpose**: Sets up Python environment with Poetry
- **Features**:
  - Installs Python 3.12.5
  - Validates pyproject.toml
  - Installs Poetry
  - Caches virtual environment
  - Installs dependencies
- **Usage**: Call in workflow steps for Python projects using Poetry

### Cloudflare PR previews

Use `.github/workflows/cloudflare-preview.yml` with a dedicated preview-only Cloudflare account/token. Caller must trigger pull_request opened, synchronize, reopened, labeled and closed. Only same-repository PRs are eligible; the default opt-in label is preview (empty string enables every eligible PR). Inputs: project-name (unique lowercase slug), working-directory, build-command, config, preview-label. Bun frozen installation is used. Supply a preview-only Wrangler config with no production routes, domains, triggers or bindings, workers_dev enabled, and a build command producing its entry point. Set CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID; optional PREVIEW_BUILD_ENV is dotenv text and PREVIEW_RUNTIME_ENV is a JSON object of string secrets. Never use production credentials or enable on untrusted branches: PR code executes with preview credentials. Worker URLs are public unless separately protected. Closing a PR deletes its named worker; removing the label does not delete it. Enable workers.dev on the account once. Deployment and deletion require Workers Scripts edit permission. The workflow posts or updates a PR comment. Review build/runtime compatibility and Cloudflare quotas before use.
