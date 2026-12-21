# NPM release action

The default `release-mode: semantic` retains Semantic Release and the existing build workflow.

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

The example assumes a successful `verify` job. Package-version mode uses the manifest version (no tag generation or Semantic Release), checks that exact version in GitHub Packages, and skips existing versions. It publishes only to GitHub Packages with restricted access using the repository's built-in token. It never falls back to npmjs.org. The package must have a scoped name, omit `private: true`, and declare its repository and GitHub registry in `publishConfig`. New packages are private by default; check the package's visibility and access after its first publication.

`skip-build: 'true'` also skips dependency installation; only use it for source-only packages whose packed files require no generated artifacts. Otherwise the existing dependency installation and build steps run. `package-scope` defaults to the repository owner's scope. Bump package.json's version for each new publication. Serialize publishing jobs for the same package and run only on trusted refs after CI passes.
