# Upstream template synchronization

Use the reusable workflow to propose updates to a copied, allowlisted upstream
template. It works with the version 1 `template-sources.json` emitted by the
Expo workspace generator. It never merges a PR or writes to the default branch.

## Manifest

```json
{
    "version": 1,
    "api": {
        "repository": "victory-sokolov/fastify-api-boilerplate",
        "commit": "9ce7b55e1013c146ff344aaee49e68dab41a2acb",
        "directory": "apps/api",
        "files": [
            {
                "path": "src/index.ts",
                "hash": "<SHA-256 of exact bytes at the pinned upstream commit>"
            }
        ]
    }
}
```

Include every originally managed file with its actual SHA-256. The workflow
verifies the manifest hashes against the old upstream Git commit. It also
compares executable file modes. Other manifest source keys remain unchanged.
The old commit must remain available in upstream Git history.

## Caller

Copy [the Expo/Fastify example](../../examples/template-sync-expo.yml) to the
private generated workspace's `.github/workflows/template-sync.yml`. Configure
the `TEMPLATE_SYNC_APP_ID` repository variable and
`TEMPLATE_SYNC_APP_PRIVATE_KEY` secret. Start with a manual dry run. The example
uses an immutable commit SHA; change the reviewed SHA before a scheduled run
can propose newer upstream changes. It intentionally does not auto-follow main.

Install the GitHub App on only the upstream and downstream repositories. Grant
the App repository Contents read/write and Pull requests read/write. The workflow
creates separate installation tokens: read-only Contents scoped to the upstream,
and Contents + Pull requests write scoped to the downstream only for apply mode.
The default GitHub token is read-only. App tokens are revoked by the token action.
The workflow refuses non-public upstream content in non-private downstream
repositories. Do not copy upstream secrets even in private repositories.

The caller supplies an explicit JSON allowlist of exact relative paths and
directory prefixes ending in `/`. New files are considered only inside that
allowlist. Every baseline path must still be allowed. The workflow blocks common
secret paths, GitHub workflow directories, keys, symlinks, submodules, traversal,
and file/directory collisions. File names and hashes are validated. This is not
a secret scanner; the upstream must already be sanitized.

## Conflict and PR policy

| Upstream | Local | Result |
| --- | --- | --- |
| unchanged | unchanged | no action |
| unchanged | modified/deleted | preserve local |
| modified/deleted | unchanged | propose upstream change |
| same as local | modified identically | advance baseline |
| modified | modified differently | fail entire plan |
| added | conflicting local file | fail entire plan |

A dry run reads Git objects and prints path-level changes, preserved files and
conflicts; it does not mint a write token or modify the downstream repository.
Apply mode creates an isolated Git index and appends a commit to
`template-sync/<source-key>` when there is a managed change. It creates or reuses
one App-owned review PR. Repeated runs with the same revision do not create
duplicate commits or PRs. If the branch diverges from the default branch, contains
unrelated changes, or is not owned by the App, it stops for human review.
A failed PR creation can recover only an existing branch whose tree exactly
matches the current proposal. Never force-push. After merge, delete the sync
branch before the next cycle, particularly after squash/rebase merge.

Review upstream changes, resolve conflicts manually, regenerate OpenAPI clients
and the root Bun lockfile where needed, and run both mobile and API CI. The
workflow does not execute upstream code, install product dependencies, generate
API types, or bypass required checks. A product-specific CI workflow should
verify the complete product before merge.

To roll back an unmerged proposal, close the PR and delete its branch. To roll
back a merged proposal, revert the merge (including its manifest), review the
pinned SHA and rerun checks. Do not manually edit baseline hashes to hide conflicts.

The reusable workflow and its bundled composite action currently follow the
repository's existing `@main` internal action convention. Review and pin caller
workflow revisions after release; the upstream template revision itself must
always be a full commit SHA.
