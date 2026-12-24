const { createRequire } = require('node:module');
const { appendFileSync } = require('node:fs');
const { dirname, resolve } = require('node:path');

try {
    const engines = [...new Set((process.env.BROWSERS ?? '').trim().split(/\s+/).filter(Boolean))].sort();
    if (!engines.length || engines.some((engine) => !['chromium', 'firefox', 'webkit'].includes(engine))) {
        throw new Error('Provide one or more browser engines: chromium, firefox, webkit.');
    }

    let version = process.env.PLAYWRIGHT_VERSION ?? '';
    let cli = '';
    if (!version || process.env.REQUIRE_PROJECT_VERSION === 'true') {
        const projectRequire = createRequire(resolve('package.json'));
        const manifestPath = projectRequire.resolve('playwright/package.json');
        const manifest = projectRequire(manifestPath);
        if (version && version !== 'latest' && version !== manifest.version) {
            throw new Error(`The requested Playwright version (${version}) differs from the installed version (${manifest.version}). Update the project lockfile to change versions.`);
        }
        version = manifest.version;
        cli = resolve(dirname(manifestPath), manifest.bin.playwright);
    }

    const exactVersion = /^\d+\.\d+\.\d+(?:-[\w.-]+)?$/;
    if (version !== 'latest' && !exactVersion.test(version)) {
        throw new Error('Set playwright-version to an exact version or latest.');
    }
    if (process.env.CACHE_BROWSERS === 'true' && !exactVersion.test(version)) {
        throw new Error('Browser caching requires an exact Playwright version.');
    }

    appendFileSync(process.env.GITHUB_OUTPUT, [
        `cli=${cli}`,
        `version=${version}`,
        `engines=${engines.join(' ')}`,
        `cache-engines=${engines.join('-')}`,
        '',
    ].join('\n'));
} catch (error) {
    console.error(`::error::${error.message}`);
    process.exitCode = 1;
}
