# NPM release action

In the default `release-mode: semantic`, Semantic Release owns publication through the project's plugins. Configure registry and access in the project, for example through `publishConfig`. To keep a setup where Semantic Release creates the Git release and the action publishes the package, set `publish-strategy: action` and configure Semantic Release to prepare the package version without publishing it, for example with `@semantic-release/npm` and `npmPublish: false`. Use `npm-access` for npmjs.org publication by the action.

Both action-managed publishing paths check the exact package version and fail on registry errors other than a missing version. `skip-version-check: 'true'` bypasses that lookup. Existing semantic callers using the Semantic Release npm plugin can remove their `skip-version-check` input. Source-only projects can use `skip-build: 'true'` to skip the build and still install dependencies in semantic mode.

For GitHub Packages in semantic mode, configure `registry: github`, the package scope, and `publish-token` for cross-owner publication. The action passes the registry token as both `NPM_TOKEN` and `NODE_AUTH_TOKEN`; GitHub releases and tags still use the repository's `GITHUB_TOKEN`.

```yaml
- uses: victory-sokolov/github-actions/.github/actions/npm-release@main
  with:
    package-manager: bun
    node-version: '26'
    registry: github
    release-mode: semantic
    package-scope: '@scope'
    publish-token: ${{ secrets.GH_PACKAGES_TOKEN }}
    skip-build: 'true'
```

The example requires `contents: write` in the caller, a restricted GitHub Packages manifest, and the Semantic Release npm and GitHub plugins. Grant `packages: write` if publishing with the same-owner repository token.

For a source-only CLI whose version is maintained in package.json, use:

```yaml
jobs:
  publish:
    if: github.event_name == 'push' && github.ref == 'refs/heads/main'
    needs: verify
    runs-on: ubuntu-latest
    permissions:
      contents: read
      packages: write
    steps:
      - uses: victory-sokolov/github-actions/.github/actions/npm-release@main
        with:
          registry: github
          release-mode: package-version
          skip-build: 'true'
```

The example assumes a successful `verify` job. Package-version mode uses the manifest version (no tag generation or Semantic Release), checks that exact version in GitHub Packages, and skips existing versions. With `registry: github`, it publishes to GitHub Packages with restricted access using the repository's built-in token by default. With `registry: npm`, it publishes explicitly to npmjs.org; supply `npm-access: public` for a public scoped package and configure npm trusted publishing. Neither registry falls back to the other. The package must have a scoped name, omit `private: true`, and declare its repository and GitHub registry in `publishConfig`. New packages are private by default; check the package's visibility and access after its first publication.

In package-version mode, `skip-build: 'true'` also skips dependency installation; only use it for source-only packages whose packed files require no generated artifacts. Otherwise the existing dependency installation and build steps run. `package-scope` defaults to the repository owner's scope. For a scope owned by another GitHub account or organization, explicitly set `package-scope` and provide `publish-token: ${{ secrets.GH_PACKAGES_TOKEN }}` from a PAT (classic) with `write:packages` and permission to publish in that namespace. A cross-owner scope without an explicit token is rejected. Bump package.json's version for each new publication. Serialize publishing jobs for the same package and run only on trusted refs after CI passes.

## Publish a workspace package to npm

Use the root lockfile and target just the package for its build and publish commands. The package's manifest supplies the version; bump it before each new publication. Existing root-level callers do not need to change.

```yaml
- uses: victory-sokolov/github-actions/.github/actions/npm-release@main
  with:
    package-manager: bun
    node-version: '26'
    registry: npm
    release-mode: package-version
    npm-access: public
    working-directory: packages/my-cli
```

Grant `contents: read` and `id-token: write` in the calling job. Run on a trusted ref only after validation. The root dependency installation remains unchanged; `working-directory` selects the package for the build, Semantic Release (if selected), and exact-version publication. For a private source repository, configure provenance in the package manifest as required by npm.

## Authentication for npmjs.org

By default, `registry: npm` uses trusted publishing (OIDC). It requires a GitHub-hosted runner, Node.js >=22.14.0, npm >=11.5.1, and `id-token: write`. No `NPM_TOKEN` is needed for publishing; the release steps ignore an inherited publishing token in OIDC mode. Do not configure npm publishing credentials in the project's `.npmrc`.

1. First publish a new package interactively with your npm account and 2FA (or use staged publishing and approve the initial version). Trusted publishing cannot create a new package.
2. In the npm package settings, add a GitHub Actions trusted publisher with the owner, repository, and filename of the **calling** workflow (e.g. `release.yml`), not this composite action or a called reusable workflow. Set the environment only if the caller uses one.
3. Grant `id-token: write` to the release job, remove its `NPM_TOKEN` environment entry, and release a subsequent version. Use a current Semantic Release npm plugin that supports OIDC if Semantic Release owns publication.
4. Verify the release, then remove unused publishing secrets and restrict token-based publication in the package settings.

For migration only, existing token-based callers can explicitly set `npm-auth: token` and supply `NPM_TOKEN`. npm plans to end direct publishing using 2FA-bypass tokens on February 28, 2027. GitHub Packages authentication is unchanged. For restricted npm packages, the exact-version lookup may need authentication separately; use `skip-version-check: 'true'` if anonymous lookup is unavailable and ensure the version is new.

See [npm trusted publishing](https://docs.npmjs.com/trusted-publishers/).
