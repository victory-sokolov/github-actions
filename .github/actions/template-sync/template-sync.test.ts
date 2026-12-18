import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test, type TestContext } from 'node:test';

import { classify, git, planSync, textGit, validateInclude, type SyncOptions } from './planner';
import { buildTree, publishSync, type PublishOptions, type PublishTransport, type PullRequest } from './publisher';

const hash = (value: string): string => createHash('sha256').update(value).digest('hex');
const put = (root: string, path: string, content: string): void => {
    const target = join(root, path);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, content);
};

const commit = (root: string): string => {
    git(root, ['add', '-A']);
    git(root, ['commit', '-m', 'fixture']);
    return textGit(root, ['rev-parse', 'HEAD']);
};

const init = (root: string): void => {
    mkdirSync(root);
    git(root, ['init', '-b', 'main']);
    git(root, ['config', 'user.email', 'test@example.com']);
    git(root, ['config', 'user.name', 'Test']);
};

const fixture = (t: TestContext) => {
    const root = mkdtempSync(join(tmpdir(), 'template-sync-test-'));
    t.after(() => rmSync(root, { recursive: true, force: true }));
    const upstream = join(root, 'upstream');
    const target = join(root, 'target');
    init(upstream);
    init(target);
    const files = [
        { path: 'src/keep.ts', content: 'original keep' },
        { path: 'src/update.ts', content: 'original update' },
        { path: 'src/remove.ts', content: 'original remove' },
        { path: 'src/local.ts', content: 'original local' },
    ];
    for (const file of files) {
        put(upstream, file.path, file.content);
        put(target, 'apps/api/' + file.path, file.content);
    }
    const original = commit(upstream);
    put(target, 'apps/mobile/main.ts', 'mobile untouched');
    put(target, 'template-sources.json', JSON.stringify({
        version: 1,
        mobile: { repository: 'owner/mobile', commit: 'unchanged' },
        api: {
            repository: 'owner/api',
            commit: original,
            directory: 'apps/api',
            files: files.map(file => ({ path: file.path, hash: hash(file.content) })),
        },
    }));
    const targetCommit = commit(target);
    const options: SyncOptions = {
        target,
        upstream,
        targetCommit,
        upstreamRepository: 'owner/api',
        upstreamCommit: original,
        manifestPath: 'template-sources.json',
        sourceKey: 'api',
        include: ['src/'],
    };
    return { root, target, upstream, original, options };
};

const treeCommit = (options: SyncOptions): string => {
    const tree = buildTree(options, planSync(options));
    return textGit(options.target, ['commit-tree', tree, '-p', options.targetCommit, '-m', 'proposal']);
};

test('three-way classification preserves local edits and detects overlapping changes', () => {
    const original = { hash: 'a', mode: '100644' };
    const local = { hash: 'b', mode: '100644' };
    const upstream = { hash: 'c', mode: '100644' };
    assert.equal(classify(original, local, original), 'preserve');
    assert.equal(classify(original, original, upstream), 'apply');
    assert.equal(classify(original, local, local), 'adopt');
    assert.equal(classify(original, local, upstream), 'conflict');
    assert.equal(classify(undefined, local, upstream), 'conflict');
    assert.equal(classify(original, original, undefined), 'apply');
    assert.equal(classify(original, undefined, undefined), 'adopt');
});

test('Git fixture applies additions, updates and deletions without touching mobile or working tree', t => {
    const { target, upstream, options } = fixture(t);
    put(target, 'apps/api/src/local.ts', 'local edit');
    options.targetCommit = commit(target);
    put(upstream, 'src/update.ts', 'upstream update');
    put(upstream, 'src/new.ts', 'new source');
    put(upstream, 'src/.env', 'secret excluded');
    put(upstream, '.github/workflows/unsafe.yml', 'excluded');
    rmSync(join(upstream, 'src/remove.ts'));
    options.upstreamCommit = commit(upstream);

    const plan = planSync(options);
    assert.deepEqual(plan.conflicts, []);
    assert.deepEqual(plan.preserved, ['apps/api/src/local.ts']);
    assert.deepEqual(plan.changes.map(change => [change.action, change.path]), [
        ['add', 'apps/api/src/new.ts'],
        ['delete', 'apps/api/src/remove.ts'],
        ['update', 'apps/api/src/update.ts'],
    ]);
    const result = treeCommit(options);
    assert.equal(textGit(target, ['show', result + ':apps/api/src/local.ts']), 'local edit');
    assert.equal(textGit(target, ['show', result + ':apps/api/src/update.ts']), 'upstream update');
    assert.equal(textGit(target, ['show', result + ':apps/mobile/main.ts']), 'mobile untouched');
    assert.throws(() => textGit(target, ['show', result + ':apps/api/src/remove.ts']));
    assert.throws(() => textGit(target, ['show', result + ':apps/api/src/.env']));
    assert.equal(readFileSync(join(target, 'apps/api/src/update.ts'), 'utf8'), 'original update');
    assert.equal(textGit(target, ['status', '--porcelain']), '');
    const manifest = JSON.parse(textGit(target, ['show', result + ':template-sources.json']));
    assert.equal(manifest.api.commit, options.upstreamCommit);
    assert.equal(manifest.mobile.commit, 'unchanged');
    const repeat = planSync({ ...options, targetCommit: result });
    assert.equal(repeat.manifest, undefined);
    assert.equal(repeat.changes.length, 0);
});

test('conflicts prevent all writes and checksums, paths and symlinks are validated', t => {
    const { target, upstream, options } = fixture(t);
    put(target, 'apps/api/src/update.ts', 'custom change');
    options.targetCommit = commit(target);
    put(upstream, 'src/update.ts', 'upstream change');
    put(upstream, 'src/new.ts', 'new source');
    options.upstreamCommit = commit(upstream);
    const plan = planSync(options);
    assert.deepEqual(plan.conflicts, ['apps/api/src/update.ts']);
    assert.throws(() => buildTree(options, plan), /Template conflicts/);
    assert.throws(() => validateInclude(['../src/']), /Unsafe/);
    assert.throws(() => validateInclude(['.github/']), /sensitive/);
    assert.throws(() => planSync({ ...options, upstreamCommit: 'main' }), /immutable/);

    symlinkSync('keep.ts', join(upstream, 'src/symlink.ts'));
    options.upstreamCommit = commit(upstream);
    assert.throws(() => planSync(options), /symlinks/);
    const manifest = JSON.parse(readFileSync(join(target, 'template-sources.json'), 'utf8'));
    manifest.api.files[0].hash = '0'.repeat(64);
    put(target, 'template-sources.json', JSON.stringify(manifest));
    options.targetCommit = commit(target);
    assert.throws(() => planSync(options), /checksum/);
});

test('identical edits advance the baseline; unrelated upstream changes do not churn the manifest', t => {
    const { target, upstream, options } = fixture(t);
    put(upstream, 'outside.txt', 'unmanaged');
    options.upstreamCommit = commit(upstream);
    assert.equal(planSync(options).manifest, undefined);
    put(upstream, 'src/update.ts', 'same edit');
    put(target, 'apps/api/src/update.ts', 'same edit');
    options.upstreamCommit = commit(upstream);
    options.targetCommit = commit(target);
    const plan = planSync(options);
    assert.deepEqual(plan.changes, []);
    assert.ok(plan.manifest);
    assert.deepEqual(plan.conflicts, []);
});

test('publish appends one branch, reuses one PR, handles retry and refuses stale base', t => {
    const { root, target, upstream, options } = fixture(t);
    const remote = join(root, 'remote.git');
    git(root, ['clone', '--bare', target, remote]);
    const refs = {
        base: 'refs/heads/main',
        sync: 'refs/heads/template-sync/api',
    };
    const prs: PullRequest[] = [];
    let pushes = 0;
    let creates = 0;
    let failCreate = true;
    const url = 'https://github.com/owner/product/pull/1';
    const transport: PublishTransport = {
        readRef: ref => textGit(target, ['ls-remote', '--refs', remote, ref]).split('\t')[0] || undefined,
        fetch: ref => { git(target, ['fetch', remote, ref]); },
        push: (sha, ref) => {
            assert.equal(ref, refs.sync);
            git(target, ['push', remote, sha + ':' + ref]);
            pushes++;
        },
        list: () => prs,
        create: branch => {
            assert.equal(branch, 'template-sync/api');
            if (failCreate) {
                failCreate = false;
                throw new Error('simulated PR creation failure');
            }
            creates++;
            prs.push({
                number: 1,
                html_url: url,
                user: { login: 'sync-app[bot]' },
                head: { repo: { full_name: 'owner/product' } },
            });
            return url;
        },
    };
    const publishOptions: PublishOptions = {
        ...options,
        repository: 'owner/product',
        base: 'main',
        appSlug: 'sync-app',
        token: 'fixture-only',
    };
    assert.match(publishSync(publishOptions, transport), /No upstream changes/);
    assert.equal(pushes, 0);
    put(upstream, 'src/update.ts', 'update 1');
    publishOptions.upstreamCommit = commit(upstream);
    assert.throws(() => publishSync(publishOptions, transport), /simulated/);
    assert.equal(pushes, 1);
    assert.equal(publishSync(publishOptions, transport), url);
    assert.equal(creates, 1);
    assert.equal(pushes, 1);
    assert.match(publishSync(publishOptions, transport), /Existing review PR/);
    assert.equal(pushes, 1);

    put(upstream, 'src/update.ts', 'update 2');
    publishOptions.upstreamCommit = commit(upstream);
    assert.match(publishSync(publishOptions, transport), /Existing review PR/);
    assert.equal(pushes, 2);
    assert.equal(creates, 1);
    const head = transport.readRef(refs.sync)!;
    transport.fetch(refs.sync);
    assert.equal(textGit(target, ['show', head + ':apps/api/src/update.ts']), 'update 2');
    assert.equal(transport.readRef(refs.base), options.targetCommit);
    prs[0]!.user.login = 'human';
    assert.throws(() => publishSync(publishOptions, transport), /not owned/);
    prs[0]!.user.login = 'sync-app[bot]';

    put(target, 'apps/mobile/main.ts', 'new product feature');
    const updatedBase = commit(target);
    git(target, ['push', remote, updatedBase + ':' + refs.base]);
    assert.throws(() => publishSync(publishOptions, transport), /Default branch advanced/);
    assert.throws(() => publishSync({ ...publishOptions, targetCommit: updatedBase }, transport), /diverged/);
    assert.equal(pushes, 2);
});
