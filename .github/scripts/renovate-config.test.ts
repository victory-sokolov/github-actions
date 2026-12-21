import { describe, expect, test } from 'bun:test';

type RenovateConfig = {
    enabledManagers: string[];
    customManagers: {
        depNameTemplate: string;
        datasourceTemplate: string;
        matchStrings: string[];
    }[];
    packageRules: {
        matchManagers?: string[];
        matchPackageNames?: string[];
        enabled?: boolean;
        groupName?: string;
    }[];
};

const workflow = Bun.YAML.parse(
    await Bun.file(new URL('../workflows/renovate.yml', import.meta.url)).text(),
) as {
    jobs: { renovate: { steps: { env: { RENOVATE_CONFIG: string } }[] } };
};
const config = JSON.parse(workflow.jobs.renovate.steps[0].env.RENOVATE_CONFIG) as RenovateConfig;
const bunManager = config.customManagers.find(manager => manager.depNameTemplate === 'bun')!;

function extractPins(yaml: string): string[] {
    return bunManager.matchStrings.flatMap(pattern =>
        [...yaml.matchAll(new RegExp(pattern, 'g'))].map(match => match.groups!.currentValue),
    );
}

describe('Renovate Bun runtime coverage', () => {
    test('enables built-in and custom runtime managers', () => {
        for (const manager of ['npm', 'bun', 'bun-version', 'github-actions', 'dockerfile', 'docker-compose', 'custom.regex']) {
            expect(config.enabledManagers).toContain(manager);
        }
        expect(bunManager.datasourceTemplate).toBe('npm');
    });

    test('extracts pinned workflow and composite action input defaults', () => {
        expect(extractPins([
            '    bun_version:',
            '        description: Bun runtime',
            '        type: string',
            "        default: '1.3.14'",
            '',
            '    bun-version:',
            '        required: false',
            '        default: 1.4.5',
        ].join('\n'))).toEqual(['1.3.14', '1.4.5']);
    });

    test('extracts custom overrides without duplicating native setup-bun input extraction', () => {
        expect(extractPins([
            '    bun_version: "1.3.14"',
            '    bun-version: 1.4.5 # renovate: bun',
            '    bun-version: 1.4.5',
            "    bun_version: latest",
            "    bun_version: ${{ inputs.bun_version }}",
        ].join('\n'))).toEqual(['1.3.14', '1.4.5']);
    });

    test('does not extract floating versions or unrelated defaults', () => {
        expect(extractPins([
            '    bun_version:',
            "        default: ''",
            '    node-version:',
            '        default: 24.0.0',
            '    bun-version:',
            '        default: latest',
        ].join('\n'))).toEqual([]);
    });

    test('leaves action references to Dependabot and groups Bun updates', () => {
        const disable = config.packageRules.find(rule =>
            rule.matchManagers?.includes('github-actions') && rule.enabled === false,
        );
        const enable = config.packageRules.find(rule =>
            rule.matchManagers?.includes('github-actions') && rule.enabled === true,
        );
        expect(disable).toBeDefined();
        expect(enable?.matchPackageNames).toContain('bun');
        expect(enable?.matchPackageNames).not.toContain('oven-sh/setup-bun');
        const group = config.packageRules.find(rule => rule.groupName === 'Bun runtime');
        expect(group?.matchPackageNames).toContain('bun');
        expect(group?.matchPackageNames).toContain('oven/bun');
    });
});
