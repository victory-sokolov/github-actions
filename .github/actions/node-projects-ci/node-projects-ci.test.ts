import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { getCheckArgs, getInstallCommand, parseProjects, verifyProjects } from './node-projects-ci.ts';

function fixture(t: { after: (fn: () => void) => void }): string {
    const root = mkdtempSync(join(tmpdir(), 'node-projects-ci-'));
    t.after(() => rmSync(root, { recursive: true, force: true }));
    mkdirSync(join(root, 'child'));
    mkdirSync(join(root, 'other'));
    return root;
}

test('normalizes directories and rejects invalid, duplicate, or escaping paths', t => {
    const root = fixture(t);
    const projects = parseProjects(['.', { directory: 'child', scopeNestedLint: true }], root);
    assert.deepEqual(projects.map(project => project.path), ['.', 'child']);
    assert.equal(projects[1].scopeNestedLint, true);
    for (const input of [null, [], [null], [''], [root], ['.','./'], ['..']]) {
        assert.throws(() => parseProjects(input, root));
    }
    symlinkSync(tmpdir(), join(root, 'escape'), 'dir');
    assert.throws(() => parseProjects(['escape'], root), /inside the checkout/);
});

test('uses the owning lockfile and freezes installs by default', t => {
    const root = fixture(t);
    writeFileSync(join(root, 'bun.lock'), '');
    writeFileSync(join(root, 'child', 'pnpm-lock.yaml'), '');
    const [bun, pnpm, missing] = parseProjects(['.', 'child', 'other'], root);
    assert.deepEqual(getInstallCommand(bun), {
        manager: 'bun',
        args: ['install', '--ignore-scripts', '--frozen-lockfile'],
    });
    assert.deepEqual(getInstallCommand(pnpm), {
        manager: 'pnpm',
        args: ['install', '--ignore-scripts', '--frozen-lockfile'],
    });
    assert.equal(getInstallCommand(missing), null);
    assert.deepEqual(getInstallCommand({ ...missing, allowUnlocked: true }), {
        manager: 'bun',
        args: ['install', '--ignore-scripts'],
    });
});

test('only scopes lint to declared child projects when enabled', t => {
    const root = fixture(t);
    const projects = parseProjects([{ directory: '.', scopeNestedLint: true }, 'child', 'other'], root);
    assert.deepEqual(getCheckArgs(projects[0], projects, 'lint'), [
        'run', 'lint', '--ignore-pattern', 'child/**', '--ignore-pattern', 'other/**',
    ]);
    assert.deepEqual(getCheckArgs(projects[0], projects, 'test'), ['run', 'test']);
    assert.deepEqual(getCheckArgs(projects[1], projects, 'lint'), ['run', 'lint']);
});

test('runs available standard scripts and aggregates failures across projects', t => {
    const root = fixture(t);
    for (const path of ['.', 'child', 'other']) {
        writeFileSync(join(root, path, 'bun.lock'), '');
        writeFileSync(join(root, path, 'package.json'), JSON.stringify({ scripts: { lint: 'lint', test: 'test' } }));
    }
    const calls: string[] = [];
    const failures = verifyProjects(parseProjects(['.', 'child', 'other'], root), (project, command, args, label) => {
        calls.push(project.path + ':' + command + ':' + args.join(' '));
        return !(project.path === '.' && label === 'lint') && !(project.path === 'child' && label === 'install');
    });
    assert.deepEqual(failures, ['.: lint', 'child: install']);
    assert.ok(calls.includes('.:bun:run test'));
    assert.ok(!calls.includes('child:bun:run test'));
    assert.ok(calls.includes('other:bun:run test'));
    assert.ok(!calls.some(call => call.endsWith('run build')));
});

test('continues checking projects after an unreadable manifest', t => {
    const root = fixture(t);
    writeFileSync(join(root, 'child', 'bun.lock'), '');
    writeFileSync(join(root, 'child', 'package.json'), '{"scripts":{"test":"test"}}');
    const calls: string[] = [];
    const failures = verifyProjects(parseProjects(['.', 'child'], root), (project, _command, _args, label) => {
        calls.push(project.path + ':' + label);
        return true;
    });
    assert.equal(failures.length, 1);
    assert.match(failures[0], /^\.: .*package\.json/);
    assert.deepEqual(calls, ['child:install', 'child:test']);
});
