# Lefthook Configuration

[Lefthook](https://github.com/evilmartians/lefthook) is a fast and powerful Git hooks manager for any type of project. It's written in Go and supports parallel execution of hooks.

## Usage

Create a `lefthook.yml` in your project root that references this remote configuration:

```yaml
remote:
  git: https://github.com/victory-sokolov/github-actions
  config: hooks/lefthook/lefthook.yml
```

Then install the hooks:

```bash
lefthook install
```

## Available Pre-commit Commands

This configuration runs the following commands in order before each commit:

| Command | Description | Required Script |
|---------|-------------|-----------------|
| `merge-conflict-markers` | Blocks commits when staged files contain unresolved merge conflict markers | — |
| `deps-sync` | Updates the lockfile when `package.json` is staged | `sfw bun install --lockfile-only --ignore-scripts` |
| `lint` | Applies and stages automatic lint fixes on staged paths | `bun run lint:fix` |
| `format` | Formats and stages edits on staged paths | `bun run format` |
| `typecheck` | Runs TypeScript type checking | `bun run typecheck` |
| `duplicate-code` | Checks for duplicate code | `bun run jscpd` |

## Prerequisites

Your project must have these npm scripts defined in `package.json`:

```json
{
  "scripts": {
    "lint:fix": "oxlint --fix",
    "format": "oxfmt --write",
    "typecheck": "tsc --noEmit"
  }
}
```

The lint and format jobs pass staged paths to Oxlint and Oxfmt. Keep directory arguments out of these scripts so the hook can control which files they edit. Lefthook stages the fixes, then reapplies any unstaged edits. If Git cannot reapply an unstaged edit because it overlaps a fix, Lefthook stops the commit and restores the original staged and unstaged changes.

## Customization

You can extend or override the remote configuration by adding commands to your local `lefthook.yml`:

```yaml
remote:
  git: https://github.com/YOUR_ORG/github-actions
  config: hooks/lefthook/lefthook.yml

pre-commit:
  commands:
    # Add custom commands
    test:
      run: bun test
```

For more information, see the [Lefthook documentation](https://github.com/evilmartians/lefthook/blob/master/docs/full_guide.md).
