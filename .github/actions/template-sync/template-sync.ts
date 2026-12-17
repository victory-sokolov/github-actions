import { appendFileSync } from 'node:fs';

import { planSync, validateCommit, validateInclude, type SyncOptions } from './planner';
import { assertConflictFree, publishSync } from './publisher';

const required = (key: string): string => {
    const value = process.env[key];
    if (!value) throw new Error('Missing configuration: ' + key);
    return value;
};

const main = (): void => {
    const options: SyncOptions = {
        target: required('SYNC_TARGET'),
        upstream: required('SYNC_UPSTREAM'),
        targetCommit: validateCommit(required('SYNC_TARGET_COMMIT')),
        upstreamRepository: required('SYNC_UPSTREAM_REPOSITORY'),
        upstreamCommit: validateCommit(required('SYNC_UPSTREAM_COMMIT')),
        manifestPath: required('SYNC_MANIFEST'),
        sourceKey: required('SYNC_SOURCE_KEY'),
        include: validateInclude(JSON.parse(required('SYNC_INCLUDE'))),
    };
    const plan = planSync(options);
    const report = [
        '# Template synchronization',
        '',
        'Upstream: ' + options.upstreamRepository + '@' + options.upstreamCommit,
        '',
        'Managed file changes: ' + plan.changes.length,
        'Preserved local-only changes: ' + plan.preserved.length,
        'Conflicts: ' + plan.conflicts.length,
        '',
        ...plan.changes.map(change => '- ' + change.action + ': ' + change.path),
        ...plan.preserved.map(path => '- preserved: ' + path),
        ...plan.conflicts.map(path => '- conflict: ' + path),
    ].join('\n') + '\n';
    console.log(report);
    if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, report);
    assertConflictFree(plan);
    if (required('SYNC_MODE') === 'plan') return;
    if (required('SYNC_MODE') !== 'publish') throw new Error('Invalid sync mode.');
    const result = publishSync({
        ...options,
        repository: required('SYNC_REPOSITORY'),
        base: required('SYNC_BASE'),
        appSlug: required('SYNC_APP_SLUG'),
        token: required('SYNC_WRITE_TOKEN'),
    });
    console.log(result);
    if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, '\n' + result + '\n');
};

if (import.meta.main) {
    try {
        main();
    } catch (error) {
        console.error(error instanceof Error ? error.message : 'Template sync failed.');
        process.exitCode = 1;
    }
}
