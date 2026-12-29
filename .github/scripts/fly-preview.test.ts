import { expect, test } from 'bun:test';
import { readFileSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

type WorkflowStep = {
    name: string;
    if?: string;
    env?: Record<string, string>;
    run?: string;
};

const workflow = Bun.YAML.parse(
    readFileSync(join(import.meta.dir, '../workflows/fly-preview.yml'), 'utf8'),
) as {
    on: { workflow_call: { inputs: Record<string, { default: boolean }>; secrets: Record<string, { required: boolean }> } };
    jobs: { preview: { steps: WorkflowStep[] } };
};

function step(name: string): WorkflowStep {
    const found = workflow.jobs.preview.steps.find((item) => item.name === name);
    if (!found) throw new Error(`Missing step: ${name}`);
    return found;
}

test('existing review callers still require encrypted dotenv and get the DB build secret by default', () => {
    const { inputs, secrets } = workflow.on.workflow_call;
    expect(inputs['use-dotenv']?.default).toBe(true);
    expect(inputs['database-build-secret']?.default).toBe(true);
    expect(secrets.DOTENV_PRIVATE_KEY_LOCAL?.required).toBe(false);
    const validate = step('Validate encrypted local environment');
    expect(validate.if).toContain('inputs.use-dotenv');
    expect(validate.run).toContain('Missing DOTENV_PRIVATE_KEY_LOCAL');
    expect(validate.run).toContain('! -L .env.local');
});

test('dotenv-free previews append credential exclusions and do not require a dotenv file', () => {
    const cwd = mkdtempSync(join(tmpdir(), 'fly-preview-'));
    try {
        const ignore = join(cwd, 'Dockerfile.preview.dockerignore');
        writeFileSync(ignore, '!.env.local\n');
        const validate = step('Validate preview context without dotenv');
        expect(validate.if).toContain('!inputs.use-dotenv');
        const result = Bun.spawnSync(['bash', '-c', validate.run!], { cwd });
        expect(result.exitCode).toBe(0);
        const rules = readFileSync(ignore, 'utf8');
        expect(rules.lastIndexOf('**/.env*')).toBeGreaterThan(rules.indexOf('!.env.local'));
        expect(rules).toContain('**/.npmrc');
    } finally {
        rmSync(cwd, { recursive: true, force: true });
    }
});

test('database credentials are always staged at runtime and build secrets are opt-in switches', () => {
    const deploy = step('Deploy preview');
    expect(deploy.env?.USE_DOTENV).toBe('${{ inputs.use-dotenv }}');
    expect(deploy.env?.DATABASE_BUILD_SECRET).toBe('${{ inputs.database-build-secret }}');
    expect(deploy.run).toContain('if [[ "$USE_DOTENV" == true ]]');
    expect(deploy.run).toContain('if [[ "$DATABASE_BUILD_SECRET" == true ]]');
    expect(deploy.run).toContain(`printf 'DATABASE_URL=%s\\n' "$database_url" | flyctl secrets import`);
    expect(deploy.run).toContain('"${dotenv_args[@]}" "${database_args[@]}"');
});

test('deploy stages only the requested secrets for both default and dotenv-free callers', () => {
    const cwd = mkdtempSync(join(tmpdir(), 'fly-preview-deploy-'));
    const output = join(cwd, 'output');
    const imports = join(cwd, 'imports');
    const calls = join(cwd, 'calls');
    const databasePassword = 'a'.repeat(64);

    try {
        writeFileSync(join(cwd, 'flyctl'), `#!/usr/bin/env bash
case "$1 $2" in
    "apps list") printf '[{"Name":"example-preview"}]' ;;
    "ssh console") printf 'PREVIEW_DB_PASSWORD=%s\\n' "$MOCK_DB_PASSWORD" ;;
    "secrets import") cat >> "$MOCK_IMPORTS" ;;
    *) printf '%s\\n' "$*" >> "$MOCK_CALLS" ;;
esac
`, { mode: 0o755 });
        for (const enabled of [true, false]) {
            for (const path of [output, imports, calls]) writeFileSync(path, '');
            const result = Bun.spawnSync(['bash', '-c', step('Deploy preview').run!], {
                cwd,
                env: {
                    ...process.env,
                    PATH: `${cwd}:${process.env.PATH}`,
                    FLY_APP: 'example-preview',
                    FLY_ORG: 'example',
                    FLY_CONFIG: 'fly.preview.toml',
                    POSTGRES_APP: 'victory-preview-postgres',
                    REPOSITORY_ID: '123',
                    EXPECTED_SHA: 'abcdef',
                    PR_NUMBER: '1',
                    GITHUB_RUN_ID: '1',
                    GITHUB_RUN_ATTEMPT: '1',
                    GITHUB_OUTPUT: output,
                    DOTENV_PRIVATE_KEY_LOCAL: 'mock-key',
                    USE_DOTENV: String(enabled),
                    DATABASE_BUILD_SECRET: String(enabled),
                    MOCK_DB_PASSWORD: databasePassword,
                    MOCK_IMPORTS: imports,
                    MOCK_CALLS: calls,
                },
            });
            expect(result.exitCode).toBe(0);
            const staged = readFileSync(imports, 'utf8');
            const args = readFileSync(calls, 'utf8');
            expect(staged).toContain('DATABASE_URL=postgresql://preview_123:');
            expect(staged.includes('DOTENV_PRIVATE_KEY_LOCAL=')).toBe(enabled);
            expect(args.includes('--build-secret DOTENV_PRIVATE_KEY_LOCAL=')).toBe(enabled);
            expect(args.includes('--build-secret DATABASE_URL=')).toBe(enabled);
            expect(readFileSync(output, 'utf8')).toBe('url=https://example-preview.fly.dev\n');
        }
    } finally {
        rmSync(cwd, { recursive: true, force: true });
    }
});
