import { afterEach, expect, test } from 'bun:test';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const githubDirectory = join(import.meta.dir, '..');
const actionsDirectory = join(githubDirectory, 'actions');
const fixtures: string[] = [];

function fixture() {
    const path = mkdtempSync(join(tmpdir(), 'reusable-actions-'));
    fixtures.push(path);
    return path;
}

afterEach(() => {
    for (const path of fixtures.splice(0)) rmSync(path, { recursive: true, force: true });
});

test('same-revision references point to action manifests in this repository', () => {
    const manifests = readdirSync(actionsDirectory)
        .map((name) => join(actionsDirectory, name, 'action.yml'))
        .filter((path) => existsSync(path));
    const workflows = readdirSync(join(githubDirectory, 'workflows'))
        .filter((name) => /\.ya?ml$/.test(name))
        .map((name) => join(githubDirectory, 'workflows', name));
    for (const path of [...manifests, ...workflows]) {
        const document = readFileSync(path, 'utf8');
        expect(document).not.toMatch(/^\s*(?:-\s+)?uses: victory-sokolov\/github-actions\/\.github\/actions\/[^\s]+@main/m);
        for (const [, name] of document.matchAll(/^\s*(?:-\s+)?uses: \$\/\.github\/actions\/([^\s]+)$/gm)) {
            expect(manifests).toContain(join(actionsDirectory, name, 'action.yml'));
        }
    }
});

test('lockfile detection accepts older Bun locks and rejects missing locks or invalid managers', () => {
    const cwd = fixture();
    const output = join(cwd, 'output');
    const script = join(actionsDirectory, 'node-deps-cache', 'detect-package-manager.sh');
    function detect(manager: string) {
        return Bun.spawnSync(['bash', script], {
            cwd,
            env: { ...process.env, PACKAGE_MANAGER: manager, GITHUB_OUTPUT: output },
        });
    }

    expect(detect('auto').stdout.toString()).toContain('Missing npm lockfile');
    expect(detect('yarn').exitCode).toBe(1);
    writeFileSync(join(cwd, 'bun.lockb'), '');
    expect(detect('auto').exitCode).toBe(0);
    expect(readFileSync(output, 'utf8')).toBe('package-manager=bun\nlockfile=bun.lockb\n');
    expect(detect('pnpm').exitCode).toBe(1);
});

test('Playwright resolves the local project version and validates browser selection', () => {
    const cwd = fixture();
    const packagePath = join(cwd, 'node_modules', 'playwright');
    const output = join(cwd, 'output');
    mkdirSync(packagePath, { recursive: true });
    writeFileSync(join(packagePath, 'package.json'), JSON.stringify({ version: '1.64.1', bin: { playwright: 'cli.js' } }));
    const script = join(actionsDirectory, 'playwright-browsers', 'resolve-browsers.cjs');

    function resolveBrowsers(browser: string, version = '') {
        return Bun.spawnSync(['node', script], {
            cwd,
            env: { ...process.env, BROWSERS: browser, PLAYWRIGHT_VERSION: version, REQUIRE_PROJECT_VERSION: 'true', GITHUB_OUTPUT: output },
        });
    }

    expect(resolveBrowsers('webkit chromium webkit').exitCode).toBe(0);
    expect(readFileSync(output, 'utf8')).toContain('version=1.64.1\nengines=chromium webkit\n');
    expect(resolveBrowsers('chromium', '1.60.0').stderr.toString()).toContain('differs from the installed version');
    expect(resolveBrowsers('unsupported').exitCode).toBe(1);
});

test('action-managed publish checks the exact version and aborts on registry failure', () => {
    const cwd = fixture();
    const npm = join(cwd, 'npm');
    const calls = join(cwd, 'calls');
    writeFileSync(join(cwd, 'package.json'), '{"name":"@example/test","version":"1.0.0"}');
    writeFileSync(npm, `#!/usr/bin/env bash
printf '%s\\n' "$*" >> "$CALLS"
if [[ "$1" == view ]]; then
  case "$LOOKUP" in
    found) echo 1.0.0 ;;
    missing) echo 'npm error code E404' >&2; exit 1 ;;
    failed) echo 'npm error code E503' >&2; exit 1 ;;
  esac
fi
`, { mode: 0o755 });
    const script = join(actionsDirectory, 'npm-release', 'publish-package.sh');

    function publish(lookup: string, registry = 'github', directory = cwd) {
        writeFileSync(calls, '');
        const result = Bun.spawnSync(['bash', script], {
            cwd: directory,
            env: {
                ...process.env, PATH: `${cwd}:${process.env.PATH}`, CALLS: calls, LOOKUP: lookup,
                REGISTRY: registry, PACKAGE_SCOPE: '@example', SKIP_VERSION_CHECK: 'false',
                NPM_ACCESS: 'public', NODE_AUTH_TOKEN: '',
            },
        });
        return { result, calls: readFileSync(calls, 'utf8').trim().split('\n') };
    }

    const lookup = 'view @example/test@1.0.0 version --registry https://npm.pkg.github.com';
    const found = publish('found');
    expect(found.result.exitCode).toBe(0);
    expect(found.calls).toEqual([lookup]);
    const missing = publish('missing');
    expect(missing.result.exitCode).toBe(0);
    expect(missing.calls).toEqual([lookup, 'publish --registry https://npm.pkg.github.com --access restricted']);
    const failed = publish('failed');
    expect(failed.result.exitCode).toBe(1);
    expect(failed.calls).toEqual([lookup]);

    const workspace = join(cwd, 'packages', 'cli');
    mkdirSync(workspace, { recursive: true });
    writeFileSync(join(workspace, 'package.json'), '{"name":"@example/cli","version":"1.0.0"}');
    const npmLookup = 'view @example/cli@1.0.0 version --registry https://registry.npmjs.org';
    const npmFound = publish('found', 'npm', workspace);
    expect(npmFound.result.exitCode).toBe(0);
    expect(npmFound.calls).toEqual([npmLookup]);
    const npmMissing = publish('missing', 'npm', workspace);
    expect(npmMissing.result.exitCode).toBe(0);
    expect(npmMissing.calls).toEqual([npmLookup, 'publish --registry https://registry.npmjs.org --access public']);
    const npmFailed = publish('failed', 'npm', workspace);
    expect(npmFailed.result.exitCode).toBe(1);
    expect(npmFailed.calls).toEqual([npmLookup]);
});

test('npm release supports workspace package-version publishing without changing root defaults', () => {
    const action = Bun.YAML.parse(readFileSync(join(actionsDirectory, 'npm-release', 'action.yml'), 'utf8')) as {
        inputs: Record<string, { default: string }>;
        runs: { steps: { name: string; run?: string; 'working-directory'?: string }[] };
    };
    expect(action.inputs['working-directory']?.default).toBe('.');
    expect(action.inputs['release-mode']?.default).toBe('semantic');
    const steps = action.runs.steps;
    for (const name of ['🏗️ Build', '🚀 Release', 'Publish the exact package version']) {
        expect(steps.find(step => step.name === name)?.['working-directory']).toBe('${{ inputs.working-directory }}');
    }

    const validate = steps.find(step => step.name === 'Validate release settings')?.run;
    expect(validate).toBeDefined();
    for (const [registry, access, code] of [
        ['npm', 'public', 0],
        ['npm', 'invalid', 1],
        ['github', 'restricted', 0],
    ] as const) {
        const result = Bun.spawnSync(['bash', '-c', validate!], {
            env: { ...process.env, REGISTRY: registry, NPM_ACCESS: access, RELEASE_MODE: 'package-version', PUBLISH_STRATEGY: 'semantic-release', CROSS_SCOPE_AUTHORIZED: 'true' },
        });
        expect(result.exitCode).toBe(code);
    }
});

test('Next.js optimization inputs retain backwards-compatible defaults', () => {
    const workflow = Bun.YAML.parse(readFileSync(join(githubDirectory, 'workflows', 'nextjs.yml'), 'utf8')) as {
        on: { workflow_call: { inputs: Record<string, { default: boolean }> } };
        jobs: Record<string, {
            if?: string;
            strategy?: { matrix: { task: string } };
            steps: { name: string; if?: string; with?: Record<string, string>; env?: Record<string, string>; run?: string; 'continue-on-error'?: boolean }[];
        }>;
    };
    const inputs = workflow.on.workflow_call.inputs;
    for (const name of ['cache-dependencies', 'cache-nextjs', 'upload-build-artifacts', 'run-react-doctor', 'run-accessibility-tests', 'aggregate-check']) {
        expect(inputs[name]?.default).toBe(true);
    }
    expect(inputs['parallel-checks']?.default).toBe(false);
    const validate = workflow.jobs.validate;
    expect(validate.strategy?.matrix.task).toContain('inputs.parallel-checks && inputs.run-react-doctor');
    const steps = validate.steps;
    expect(steps.find(step => step.name === '📦 Setup dependencies')?.with?.['cache-dependencies']).toBe('${{ inputs.cache-dependencies }}');
    expect(steps.find(step => step.name === 'Cache incremental Next.js build data')?.if).toContain('inputs.cache-nextjs');
    expect(steps.find(step => step.name === '📤 Upload build artifacts')?.if).toContain('inputs.upload-build-artifacts');
    expect(steps.find(step => step.name === '🩺 React Doctor')?.if).toContain('inputs.run-react-doctor');
    expect(workflow.jobs['build-and-export'].if).toContain('inputs.aggregate-check || (inputs.parallel-checks && inputs.run-react-doctor)');

    const a11y = steps.find(step => step.name === '👁️ Run accessibility tests');
    expect(a11y?.if).toBe("steps.accessibility.outputs.available == 'true'");
    expect(a11y?.['continue-on-error']).toBe(true);
    for (const name of ['🏗️ Run build', '🩺 React Doctor', '👁️ Run accessibility tests']) {
        expect(steps.find(step => step.name === name)?.env?.PACKAGE_MANAGER).toBe('${{ steps.dependencies.outputs.package-manager }}');
    }

    const detect = steps.find(step => step.name === 'Detect accessibility test script')?.run;
    expect(detect).toBeDefined();
    const cwd = fixture();
    const output = join(cwd, 'output');
    for (const [scripts, available] of [[{}, false], [{ 'test:a11y': '' }, false], [{ 'test:a11y': 'echo ok' }, true]] as const) {
        writeFileSync(join(cwd, 'package.json'), JSON.stringify({ scripts }));
        writeFileSync(output, '');
        const result = Bun.spawnSync(['bash', '-c', detect!], { cwd, env: { ...process.env, GITHUB_OUTPUT: output } });
        expect(result.exitCode).toBe(0);
        expect(readFileSync(output, 'utf8')).toBe(`available=${available}\n`);
    }
});

test('dependency caching is optional for Bun, pnpm and npm', () => {
    const action = Bun.YAML.parse(readFileSync(join(actionsDirectory, 'node-deps-cache', 'action.yml'), 'utf8')) as {
        inputs: Record<string, { default: string }>;
        runs: { steps: { name: string; if?: string; with?: Record<string, string> }[] };
    };
    expect(action.inputs['cache-dependencies'].default).toBe('true');
    const steps = action.runs.steps;
    expect(steps.find(step => step.name === '🌿 Setup Node.js')?.with?.cache).toContain("inputs.cache-dependencies == 'true'");
    expect(steps.find(step => step.name === 'Setup pnpm')?.with?.cache).toBe("${{ inputs.cache-dependencies == 'true' }}");
    expect(steps.find(step => step.name === 'Cache Bun dependencies')?.if).toContain("inputs.cache-dependencies == 'true'");
});
