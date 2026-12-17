import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';

import { blob, git, planSync, textGit, type SyncOptions, type SyncPlan } from './planner';

export const assertConflictFree = (plan: SyncPlan): void => {
    if (plan.conflicts.length) throw new Error('Template conflicts: ' + plan.conflicts.join(', '));
};

/** Build a new tree using an isolated Git index, never mutate the checkout. */
export const buildTree = (options: SyncOptions, plan: SyncPlan): string => {
    assertConflictFree(plan);
    const temporary = mkdtempSync(join(tmpdir(), 'template-sync-'));
    const env = { ...process.env, GIT_INDEX_FILE: join(temporary, 'index') };
    try {
        git(options.target, ['read-tree', options.targetCommit], { env });
        const rows: string[] = [];
        for (const change of plan.changes) {
            if (change.action === 'delete') {
                rows.push('0 ' + '0'.repeat(40) + '\t' + change.path + '\0');
            } else {
                const entry = change.entry!;
                const object = git(options.target, ['hash-object', '-w', '--stdin'], {
                    input: blob(options.upstream, entry),
                    env,
                }).toString('utf8').trim();
                rows.push(entry.mode + ' ' + object + '\t' + change.path + '\0');
            }
        }
        if (plan.manifest) {
            const object = git(options.target, ['hash-object', '-w', '--stdin'], {
                input: plan.manifest,
                env,
            }).toString('utf8').trim();
            rows.push('100644 ' + object + '\t' + plan.manifestPath + '\0');
        }
        if (rows.length) git(options.target, ['update-index', '-z', '--index-info'], {
            env,
            input: rows.join(''),
        });
        return git(options.target, ['write-tree'], { env }).toString('utf8').trim();
    } finally {
        rmSync(temporary, { recursive: true, force: true });
    }
};

interface PublishOptions extends SyncOptions {
    repository: string;
    base: string;
    appSlug: string;
    token: string;
}

interface PullRequest {
    number: number;
    url: string;
    author: { login: string };
    isCrossRepository: boolean;
}

const validateRepo = (repository: string): void => {
    if (!/^[a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.-]+$/.test(repository)) {
        throw new Error('Invalid downstream repository.');
    }
};

const remoteGit = (options: PublishOptions, args: string[]): string => {
    const auth = Buffer.from('x-access-token:' + options.token).toString('base64');
    // Keep credentials out of remote URLs and command arguments.
    const env = {
        ...process.env,
        GIT_CONFIG_COUNT: '2',
        GIT_CONFIG_KEY_0: 'http.https://github.com/.extraheader',
        GIT_CONFIG_VALUE_0: 'AUTHORIZATION: basic ' + auth,
        GIT_CONFIG_KEY_1: 'core.hooksPath',
        GIT_CONFIG_VALUE_1: '/dev/null',
        GIT_TERMINAL_PROMPT: '0',
        GIT_TRACE: '0',
        GIT_CURL_VERBOSE: '0',
        GIT_TRACE_CURL: '0',
    };
    try {
        return git(options.target, args, { env }).toString('utf8').trim();
    } catch {
        throw new Error('Authenticated Git operation failed; check the App installation and branch protections.');
    }
};

const gh = (options: PublishOptions, args: string[]): string => {
    try {
        return execFileSync('gh', [...args, '--repo', options.repository], {
            env: { ...process.env, GH_TOKEN: options.token, GH_PROMPT_DISABLED: '1' },
            stdio: ['ignore', 'pipe', 'pipe'],
        }).toString('utf8').trim();
    } catch {
        throw new Error('GitHub PR operation failed; check the App permissions.');
    }
};

const listPrs = (options: PublishOptions, branch: string): PullRequest[] =>
    JSON.parse(gh(options, [
        'pr', 'list', '--head', branch, '--base', options.base, '--state', 'open',
        '--json', 'number,url,author,isCrossRepository',
    ]));

const remoteRef = (options: PublishOptions, remote: string, ref: string): string | undefined =>
    remoteGit(options, ['ls-remote', '--refs', remote, ref]).split('\t')[0] || undefined;

/** Append reviewable commits only. No force pushes, base writes, or auto-merge. */
export const publishSync = (options: PublishOptions): string => {
    validateRepo(options.repository);
    if (!options.token || !options.appSlug) throw new Error('Missing GitHub App identity.');
    const remote = 'https://github.com/' + options.repository + '.git';
    const branch = 'template-sync/' + options.sourceKey;
    const branchRef = 'refs/heads/' + branch;
    const baseRef = 'refs/heads/' + options.base;
    if (branchRef === baseRef) throw new Error('Sync branch cannot be the default branch.');

    const basePlan = planSync(options);
    assertConflictFree(basePlan);
    if (remoteRef(options, remote, baseRef) !== options.targetCommit) {
        throw new Error('Default branch advanced; run synchronization again.');
    }

    const existing = remoteRef(options, remote, branchRef);
    const prs = listPrs(options, branch);
    if (prs.length > 1 || prs.some(pr => pr.isCrossRepository || pr.author.login !== options.appSlug + '[bot]')) {
        throw new Error('An existing PR is not owned by the configured GitHub App.');
    }
    if (prs.length && !existing) throw new Error('Existing PR branch is missing.');

    let parent = options.targetCommit;
    let plan = basePlan;
    if (existing) {
        remoteGit(options, ['fetch', '--no-tags', remote, branchRef]);
        if (textGit(options.target, ['rev-parse', 'FETCH_HEAD']) !== existing) {
            throw new Error('Sync branch changed during planning; retry.');
        }
        try {
            git(options.target, ['merge-base', '--is-ancestor', options.targetCommit, existing]);
        } catch {
            throw new Error('Existing sync branch has diverged from the default branch. Review/rebase it manually.');
        }
        if (!prs.length) {
            // Recover only an exact prior proposal (for example a push succeeded but PR creation failed).
            if (!basePlan.manifest || buildTree(options, basePlan) !== textGit(options.target, ['rev-parse', existing + '^{tree}'])) {
                throw new Error('Existing sync branch has no matching open PR; review it manually.');
            }
        }
        const branchOptions = { ...options, targetCommit: existing };
        plan = planSync(branchOptions);
        assertConflictFree(plan);
        const changedPaths = git(options.target, ['diff', '--name-only', '-z', options.targetCommit, existing])
            .toString('utf8').split('\0').filter(Boolean);
        const allowed = new Set([...basePlan.allowedPaths, ...plan.allowedPaths]);
        if (changedPaths.some(path => !allowed.has(path))) {
            throw new Error('Existing sync branch contains unrelated changes; review it manually.');
        }
        parent = existing;
    }

    if (!plan.manifest && !existing) return 'No upstream changes in managed files.';
    if (plan.manifest) {
        const tree = buildTree({ ...options, targetCommit: parent }, plan);
        if (tree === textGit(options.target, ['rev-parse', options.targetCommit + '^{tree}'])) {
            throw new Error('The proposed change would empty an existing PR. Review and close the stale PR manually.');
        }
        if (tree !== textGit(options.target, ['rev-parse', parent + '^{tree}'])) {
            const env = {
                ...process.env,
                GIT_AUTHOR_NAME: options.appSlug + '[bot]',
                GIT_AUTHOR_EMAIL: options.appSlug + '[bot]@users.noreply.github.com',
                GIT_COMMITTER_NAME: options.appSlug + '[bot]',
                GIT_COMMITTER_EMAIL: options.appSlug + '[bot]@users.noreply.github.com',
            };
            const commit = git(options.target, ['commit-tree', tree, '-p', parent, '-m',
                'chore: sync ' + options.sourceKey + ' template to ' + options.upstreamCommit], { env })
                .toString('utf8').trim();
            if (remoteRef(options, remote, baseRef) !== options.targetCommit ||
                remoteRef(options, remote, branchRef) !== existing) {
                throw new Error('A branch changed during planning; retry.');
            }
            remoteGit(options, ['push', remote, commit + ':' + branchRef]);
        }
    }

    if (prs[0]) return 'Existing review PR: ' + prs[0].url;
    return gh(options, [
        'pr', 'create', '--base', options.base, '--head', branch,
        '--title', 'chore: synchronize ' + options.sourceKey + ' template',
        '--body', 'Updates allowlisted template files and the pinned manifest. Review all changes and run normal product CI. No automatic merge.',
    ]);
};
