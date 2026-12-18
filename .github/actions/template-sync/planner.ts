import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';

export interface FileState {
    hash: string;
    mode: string;
}

export interface TreeEntry {
    mode: string;
    kind: string;
    object: string;
}

export interface ManagedFile {
    path: string;
    hash: string;
}

export interface SourceManifest {
    repository: string;
    commit: string;
    directory: string;
    files: ManagedFile[];
}

export interface SyncOptions {
    target: string;
    upstream: string;
    targetCommit: string;
    upstreamRepository: string;
    upstreamCommit: string;
    manifestPath: string;
    sourceKey: string;
    include: string[];
}

interface Change {
    path: string;
    action: 'add' | 'update' | 'delete';
    entry?: TreeEntry;
}

export interface SyncPlan {
    changes: Change[];
    preserved: string[];
    conflicts: string[];
    manifestPath: string;
    manifest?: Buffer;
    allowedPaths: string[];
    directory: string;
}

export const git = (
    root: string,
    args: string[],
    options: { input?: Buffer | string; env?: NodeJS.ProcessEnv } = {},
): Buffer =>
    execFileSync('git', ['-C', root, ...args], {
        maxBuffer: 128 * 1024 * 1024,
        stdio: ['pipe', 'pipe', 'pipe'],
        ...options,
    });

export const textGit = (root: string, args: string[]): string =>
    git(root, args).toString('utf8').trim();

export const validateCommit = (value: string): string => {
    if (!/^[a-f0-9]{40}$/.test(value)) {
        throw new Error('Use an immutable full 40-character upstream commit SHA.');
    }
    return value;
};

export const validatePath = (path: string): string => {
    if (
        !/^[a-zA-Z0-9_@.+ -]+(?:\/[a-zA-Z0-9_@.+ -]+)*$/.test(path) ||
        path.split('/').some(part => part === '.' || part === '..' || part.trim() !== part)
    ) {
        throw new Error('Unsafe template path.');
    }
    return path;
};

export const forbiddenPath = (path: string): boolean =>
    path.split('/').some(part => {
        const name = part.toLowerCase();
        return (
            ['.git', '.github', 'node_modules', 'certs', 'secrets', '.ssh', '.aws', '.npmrc'].includes(name) ||
            (name.startsWith('.env') && name !== '.env.example') ||
            /\.(?:pem|key|p8|p12|pfx|jks|keystore|mobileprovision)$/i.test(name)
        );
    });

export const validateInclude = (input: unknown): string[] => {
    if (!Array.isArray(input) || !input.length || input.length > 200) {
        throw new Error('Provide a nonempty JSON array of exact paths or directory prefixes ending in /.');
    }
    const result = input.map(rule => {
        if (typeof rule !== 'string') throw new Error('Invalid include rule.');
        const path = validatePath(rule.endsWith('/') ? rule.slice(0, -1) : rule);
        if (forbiddenPath(path)) throw new Error('Include rules cannot select sensitive paths.');
        return rule;
    });
    return [...new Set(result)];
};

export const matchesInclude = (path: string, include: string[]): boolean =>
    include.some(rule => rule.endsWith('/') ? path.startsWith(rule) : path === rule);

export const readTree = (root: string, commit: string): Map<string, TreeEntry> => {
    const entries = git(root, ['ls-tree', '-r', '-z', '--full-tree', validateCommit(commit)])
        .toString('utf8')
        .split('\0')
        .filter(Boolean);
    return new Map(entries.map(line => {
        const match = /^(\d+) (\w+) ([a-f0-9]+)\t([\s\S]+)$/.exec(line);
        if (!match) throw new Error('Unexpected Git tree entry.');
        return [match[4]!, { mode: match[1]!, kind: match[2]!, object: match[3]! }];
    }));
};

export const blob = (root: string, entry: TreeEntry): Buffer => {
    if (entry.kind !== 'blob' || !['100644', '100755'].includes(entry.mode)) {
        throw new Error('Managed paths must be regular files; symlinks and submodules are forbidden.');
    }
    const size = Number(textGit(root, ['cat-file', '-s', entry.object]));
    if (!Number.isSafeInteger(size) || size > 16 * 1024 * 1024) {
        throw new Error('Managed file exceeds the 16 MiB limit.');
    }
    return git(root, ['cat-file', 'blob', entry.object]);
};

const fileState = (root: string, entry?: TreeEntry): FileState | undefined =>
    entry && { hash: createHash('sha256').update(blob(root, entry)).digest('hex'), mode: entry.mode };

const equal = (a?: FileState, b?: FileState): boolean =>
    a?.hash === b?.hash && a?.mode === b?.mode;

/** Three-way comparison: absence represents a deleted or not-yet-managed file. */
export const classify = (
    baseline?: FileState,
    local?: FileState,
    upstream?: FileState,
): 'unchanged' | 'preserve' | 'adopt' | 'apply' | 'conflict' => {
    if (equal(baseline, upstream)) return equal(baseline, local) ? 'unchanged' : 'preserve';
    if (equal(local, upstream)) return 'adopt';
    if (equal(baseline, local)) return 'apply';
    return 'conflict';
};

const readManifest = (options: SyncOptions, localTree: Map<string, TreeEntry>) => {
    const path = validatePath(options.manifestPath);
    if (!path.endsWith('.json') || forbiddenPath(path)) throw new Error('Invalid manifest path.');
    if (!/^[a-z][a-z0-9-]{0,40}$/.test(options.sourceKey) || options.sourceKey === 'constructor') {
        throw new Error('Invalid manifest source key.');
    }
    const entry = localTree.get(path);
    if (!entry || entry.mode !== '100644') throw new Error('Manifest must be a tracked regular JSON file.');
    const document = JSON.parse(blob(options.target, entry).toString('utf8'));
    if (!document || document.version !== 1 || !Object.hasOwn(document, options.sourceKey)) {
        throw new Error('Expected a version 1 template manifest with the selected source.');
    }
    const source = document[options.sourceKey] as SourceManifest;
    if (!source || source.repository !== options.upstreamRepository || !Array.isArray(source.files)) {
        throw new Error('Manifest source does not match the configured upstream repository.');
    }
    validateCommit(source.commit);
    validatePath(source.directory);
    if (forbiddenPath(source.directory) || path === source.directory || path.startsWith(source.directory + '/')) {
        throw new Error('Manifest must be outside the managed target directory.');
    }
    if (source.files.length > 2000) throw new Error('Too many managed files.');
    const paths = new Set<string>();
    for (const file of source.files) {
        if (!file || typeof file.path !== 'string' || typeof file.hash !== 'string') {
            throw new Error('Invalid managed file entry.');
        }
        validatePath(file.path);
        if (
            forbiddenPath(file.path) ||
            !matchesInclude(file.path, options.include) ||
            !/^[a-f0-9]{64}$/.test(file.hash) ||
            paths.has(file.path)
        ) {
            throw new Error('Manifest contains an unsafe, duplicate or unallowlisted managed path.');
        }
        paths.add(file.path);
    }
    return { document, source };
};

const checkCollision = (path: string, localTree: Map<string, TreeEntry>): void => {
    const parts = path.split('/');
    for (let i = 1; i < parts.length; i++) {
        if (localTree.has(parts.slice(0, i).join('/'))) throw new Error('Managed path has a non-directory ancestor.');
    }
    if ([...localTree.keys()].some(other => other.startsWith(path + '/'))) {
        throw new Error('Managed path would replace a directory; review the structural change manually.');
    }
};

/** Read only Git objects, never working-tree files or upstream executable code. */
export const planSync = (options: SyncOptions): SyncPlan => {
    options = { ...options, include: validateInclude(options.include) };
    const localTree = readTree(options.target, options.targetCommit);
    const { document, source } = readManifest(options, localTree);
    const baselineTree = readTree(options.upstream, source.commit);
    const upstreamTree = readTree(options.upstream, options.upstreamCommit);
    const baselineFiles = new Map(source.files.map(file => [file.path, file.hash]));
    const paths = [...new Set([
        ...baselineFiles.keys(),
        ...[...upstreamTree.keys()].filter(path => matchesInclude(path, options.include) && !forbiddenPath(path)),
    ])].sort();
    if (paths.length > 2000) throw new Error('Too many managed files.');
    const changes: Change[] = [];
    const preserved: string[] = [];
    const conflicts: string[] = [];
    const nextFiles: ManagedFile[] = [];
    let advanced = false;
    for (const path of paths) {
        validatePath(path);
        const destination = validatePath(source.directory + '/' + path);
        checkCollision(destination, localTree);
        const baseline = baselineFiles.has(path) ? fileState(options.upstream, baselineTree.get(path)) : undefined;
        if (baselineFiles.has(path) && baseline?.hash !== baselineFiles.get(path)) {
            throw new Error('Manifest checksum does not match its pinned upstream commit: ' + path);
        }
        const local = fileState(options.target, localTree.get(destination));
        const entry = upstreamTree.get(path);
        const upstream = fileState(options.upstream, entry);
        const decision = classify(baseline, local, upstream);
        if (decision === 'conflict') conflicts.push(destination);
        if (decision === 'preserve') preserved.push(destination);
        if (decision === 'apply') {
            changes.push({
                path: destination,
                action: !upstream ? 'delete' : local ? 'update' : 'add',
                entry,
            });
        }
        if (!equal(baseline, upstream)) advanced = true;
        if (upstream) nextFiles.push({ path, hash: upstream.hash });
    }
    const manifest = advanced
        ? Buffer.from(JSON.stringify({
            ...document,
            [options.sourceKey]: { ...source, commit: options.upstreamCommit, files: nextFiles },
        }, null, 4) + '\n')
        : undefined;
    return {
        changes,
        preserved,
        conflicts,
        manifestPath: options.manifestPath,
        manifest,
        allowedPaths: [...paths.map(path => source.directory + '/' + path), options.manifestPath],
        directory: source.directory,
    };
};
