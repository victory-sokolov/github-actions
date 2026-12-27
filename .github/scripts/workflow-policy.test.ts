import { expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

const githubDirectory = join(import.meta.dir, '..');
const detectScript = join(import.meta.dir, 'detect-node-smoke-changes.sh');

function workflow(name: string) {
    return Bun.YAML.parse(readFileSync(join(githubDirectory, 'workflows', name), 'utf8')) as {
        on: Record<string, unknown>;
        jobs: Record<string, { if?: string; needs?: string; outputs?: Record<string, string>; steps: { uses?: string }[] }>;
    };
}

test('Node smoke tests run for relevant changes and fail open when the base is unavailable', () => {
    const cwd = mkdtempSync(join(tmpdir(), 'node-smoke-changes-'));
    const output = join(cwd, 'output');

    function git(...args: string[]) {
        const result = Bun.spawnSync(['git', '-c', 'user.name=CI Test', '-c', 'user.email=ci@example.invalid', '-c', 'core.hooksPath=/dev/null', ...args], { cwd });
        expect(result.exitCode).toBe(0);
        return result.stdout.toString().trim();
    }

    function commit(path: string) {
        const absolute = join(cwd, path);
        mkdirSync(dirname(absolute), { recursive: true });
        writeFileSync(absolute, path);
        git('add', path);
        git('commit', '-qm', path);
    }

    function detect(base: string) {
        writeFileSync(output, '');
        const result = Bun.spawnSync(['bash', detectScript], {
            cwd,
            env: { ...process.env, BASE_SHA: base, GITHUB_OUTPUT: output },
        });
        expect(result.exitCode).toBe(0);
        return readFileSync(output, 'utf8').trim();
    }

    try {
        git('init', '-q');
        commit('README.md');
        const base = git('rev-parse', 'HEAD');

        commit('.github/workflows/python-ci.yml');
        expect(detect(base)).toBe('node-smoke=false');

        commit('.github/actions/node-deps-cache/action.yml');
        expect(detect(base)).toBe('node-smoke=true');

        const afterNodeChange = git('rev-parse', 'HEAD');
        commit('bun.lock');
        expect(detect(afterNodeChange)).toBe('node-smoke=true');
        expect(detect('')).toBe('node-smoke=true');
        expect(detect('0000000000000000000000000000000000000000')).toBe('node-smoke=true');
    } finally {
        rmSync(cwd, { recursive: true, force: true });
    }
});

test('the node smoke matrix is gated by the workflow lint job, with a manual full run', () => {
    const lint = workflow('actionlint.yml');
    expect(lint.on).toHaveProperty('workflow_dispatch');
    expect(lint.jobs.actionlint.outputs?.['node-smoke']).toBe('${{ steps.changes.outputs.node-smoke }}');
    expect(lint.jobs['reusable-node-smoke'].needs).toBe('actionlint');
    expect(lint.jobs['reusable-node-smoke'].if).toBe("needs.actionlint.outputs.node-smoke == 'true'");
});

test('the demonstration database never starts on a normal pull request', () => {
    expect(Object.keys(workflow('postgres-service.yml').on)).toEqual(['workflow_dispatch']);
});

test('CodeQL init and analysis use the same pinned revision', () => {
    const steps = workflow('codeql.yml').jobs.codeql.steps;
    const init = steps.find(step => step.uses?.startsWith('github/codeql-action/init@'))?.uses?.split('@')[1];
    const analyze = steps.find(step => step.uses?.startsWith('github/codeql-action/analyze@'))?.uses?.split('@')[1];
    expect(init).toMatch(/^[a-f0-9]{40}$/);
    expect(analyze).toBe(init);
});


test('Docker publishing keeps its existing triggers but skips pushes in the workflow library', () => {
    const docker = workflow('docker-build-and-push.yml');
    expect(docker.on).toHaveProperty('workflow_dispatch');
    expect(docker.on.push).toEqual({ branches: ['main', 'master'] });
    expect(docker.jobs.build_and_push.if).toBe("github.event_name != 'push' || github.repository != 'victory-sokolov/github-actions'");
});
