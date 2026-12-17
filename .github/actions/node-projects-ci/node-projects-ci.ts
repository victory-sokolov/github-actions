import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { isAbsolute, relative, resolve, sep } from 'node:path';

type Project = {
    cwd: string;
    path: string;
    allowUnlocked: boolean;
    scopeNestedLint: boolean;
};

type PackageManager = 'bun' | 'pnpm';

type RunCommand = (project: Project, command: string, args: string[], label: string) => boolean;

const CHECKS = ['lint', 'format:check', 'typecheck', 'build', 'test', 'jscpd', 'knip', 'audit'] as const;

function isOutside(path: string): boolean {
    return path === '..' || path.startsWith('..' + sep) || isAbsolute(path);
}

export function parseProjects(input: unknown, directory = process.cwd()): Project[] {
    const root = realpathSync(directory);
    if (!Array.isArray(input) || input.length === 0) {
        throw new Error('projects must be a nonempty JSON array');
    }

    const projects = input.map((value: unknown) => {
        const project = typeof value === 'string' ? { directory: value } : value;
        if (typeof project !== 'object' || project === null || Array.isArray(project)) {
            throw new Error('Project must be a directory string or an object');
        }

        const { directory, allowUnlocked, scopeNestedLint } = project as Record<string, unknown>;
        if (typeof directory !== 'string' || !directory.trim() || isAbsolute(directory)) {
            throw new Error('Project directory must be relative');
        }

        const cwd = realpathSync(resolve(root, directory));
        const path = relative(root, cwd);
        if (isOutside(path)) {
            throw new Error('Project directory must be inside the checkout');
        }
        return {
            cwd,
            path: path || '.',
            allowUnlocked: allowUnlocked === true,
            scopeNestedLint: scopeNestedLint === true,
        };
    });

    if (new Set(projects.map(project => project.cwd)).size !== projects.length) {
        throw new Error('Duplicate project directories');
    }
    return projects;
}

export function getInstallCommand(project: Project): { manager: PackageManager; args: string[] } | null {
    const hasBunLock = existsSync(resolve(project.cwd, 'bun.lock'));
    const hasPnpmLock = existsSync(resolve(project.cwd, 'pnpm-lock.yaml'));
    const manager = hasPnpmLock && !hasBunLock ? 'pnpm' : 'bun';
    if (!hasBunLock && !hasPnpmLock && !project.allowUnlocked) {
        return null;
    }

    const args = ['install', '--ignore-scripts'];
    if (hasBunLock || hasPnpmLock) {
        args.push('--frozen-lockfile');
    }
    return { manager, args };
}

export function getCheckArgs(project: Project, projects: Project[], name: string): string[] {
    const args = ['run', name];
    if (name === 'lint' && project.scopeNestedLint) {
        for (const child of projects) {
            const nested = relative(project.cwd, child.cwd);
            if (nested && !isOutside(nested)) {
                args.push('--ignore-pattern', nested.split(sep).join('/') + '/**');
            }
        }
    }
    return args;
}

function runCommand(project: Project, command: string, args: string[], label: string): boolean {
    console.log('::group::' + project.path + ' / ' + label);
    const result = spawnSync(command, args, {
        cwd: project.cwd,
        stdio: 'inherit',
        env: { ...process.env, CI: 'true' },
    });
    console.log('::endgroup::');
    if (result.status !== 0 || result.error) {
        console.error(result.error?.message ?? 'Exit status ' + result.status);
        return false;
    }
    return true;
}

export function verifyProjects(projects: Project[], run: RunCommand = runCommand): string[] {
    const failures: string[] = [];
    for (const project of projects) {
        try {
            const manifest = JSON.parse(readFileSync(resolve(project.cwd, 'package.json'), 'utf8')) as {
                scripts?: Record<string, string>;
            };
            const scripts = manifest.scripts ?? {};
            const install = getInstallCommand(project);

            if (!install) {
                failures.push(project.path + ': missing lockfile');
                continue;
            }
            if (!install.args.includes('--frozen-lockfile')) {
                console.warn('::warning::' + project.path + ' has no committed lockfile');
            }
            if (!run(project, 'sfw', [install.manager, ...install.args], 'install')) {
                failures.push(project.path + ': install');
                continue;
            }

            for (const name of CHECKS) {
                if (!scripts[name]) continue;
                if (!run(project, install.manager, getCheckArgs(project, projects, name), name)) {
                    failures.push(project.path + ': ' + name);
                }
            }
        } catch (error) {
            failures.push(project.path + ': ' + (error instanceof Error ? error.message : String(error)));
        }
    }
    return failures;
}

if (import.meta.main) {
    const projects = parseProjects(JSON.parse(process.env.PROJECTS ?? 'null'));
    const failures = verifyProjects(projects);
    if (failures.length) {
        console.error('Failed checks:\n' + failures.join('\n'));
        process.exitCode = 1;
    }
}
