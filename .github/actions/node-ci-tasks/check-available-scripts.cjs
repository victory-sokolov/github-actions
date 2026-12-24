const { appendFileSync, readFileSync } = require('node:fs');

const tasks = ['lint', 'format:check', 'typecheck', 'test', 'test:coverage', 'build', 'fallow', 'jscpd', 'knip', 'audit'];
const packageManager = process.env.PACKAGE_MANAGER ?? 'bun';
if (!['bun', 'pnpm', 'npm'].includes(packageManager)) {
    console.error(`::error::Unsupported package manager: ${packageManager}`);
    process.exit(1);
}

const { scripts = {} } = JSON.parse(readFileSync('package.json', 'utf8'));
const available = tasks.filter((task) => typeof scripts[task] === 'string' && scripts[task].trim() !== '');
const outputs = tasks.map((task) => `${task.replaceAll(':', '_')}=${available.includes(task)}`);
appendFileSync(process.env.GITHUB_OUTPUT, outputs.join('\n') + '\n');
console.log(`Available scripts: ${available.join(', ') || 'none'}`);
