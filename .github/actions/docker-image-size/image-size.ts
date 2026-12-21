/**
 * Inspect compressed registry image layer sizes by platform.
 *
 * Usage: bun image-size.ts ghcr.io/owner/image[:tag|@sha256:digest]
 * Also accepts separate image and tag/digest arguments for CI.
 * Pass --json to print the raw byte-count snapshot instead of a readable report.
 */
import { execFileSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';

type JsonRecord = Record<string, unknown>;
type Inspection = 'manifest' | 'config' | 'raw';

export type Snapshot = {
    digest: string | null;
    sizes: Record<string, number>;
};

export type DockerInspect = (reference: string, inspection: Inspection) => unknown;

const imageManifestTypes = new Set([
    'application/vnd.oci.image.manifest.v1+json',
    'application/vnd.docker.distribution.manifest.v2+json',
]);

function record(value: unknown): JsonRecord | undefined {
    return value !== null && typeof value === 'object' && !Array.isArray(value)
        ? value as JsonRecord
        : undefined;
}

function isDigest(value: unknown): value is string {
    return typeof value === 'string' && /^sha256:[a-f0-9]{64}$/.test(value);
}

function platformName(value: unknown): string | undefined {
    const platform = record(value);
    const os = platform?.os;
    const architecture = platform?.architecture;
    const variant = platform?.variant;

    if (typeof os !== 'string' || typeof architecture !== 'string' ||
        !os || !architecture || os === 'unknown' || architecture === 'unknown') {
        return undefined;
    }

    const defaultVariant = (architecture === 'arm64' && variant === 'v8') ||
        (architecture === 'amd64' && variant === 'v1');

    return typeof variant === 'string' && variant && !defaultVariant
        ? `${os}/${architecture}/${variant}`
        : `${os}/${architecture}`;
}

export function compressedLayerBytes(value: unknown): number {
    const layers = record(value)?.layers;

    if (!Array.isArray(layers)) {
        throw new Error('Image manifest does not contain layers');
    }

    return layers.reduce<number>((total, layer) => {
        const size = record(layer)?.size;

        if (typeof size !== 'number' || !Number.isSafeInteger(size) || size < 0 ||
            !Number.isSafeInteger(total + size)) {
            throw new Error('Invalid compressed layer size');
        }

        return total + size;
    }, 0);
}

export function parseReference(value: string, explicitReference?: string): [string, string] {
    if (explicitReference) {
        return [value, explicitReference];
    }

    const digestIndex = value.lastIndexOf('@');
    if (digestIndex >= 0) {
        return [value.slice(0, digestIndex), value.slice(digestIndex + 1)];
    }

    const tagIndex = value.lastIndexOf(':');
    if (tagIndex > value.lastIndexOf('/')) {
        return [value.slice(0, tagIndex), value.slice(tagIndex + 1)];
    }

    return [value, 'latest'];
}

export const dockerInspect: DockerInspect = (reference, inspection) => {
    const args = ['buildx', 'imagetools', 'inspect'];
    const format = inspection === 'manifest' ? '{{json .Manifest}}' : '{{json .Image}}';

    args.push(...(inspection === 'raw' ? ['--raw'] : ['--format', format]), reference);

    return JSON.parse(execFileSync('docker', args, {
        encoding: 'utf8',
        timeout: 60_000,
        stdio: ['ignore', 'pipe', 'pipe'],
    }));
};

export function inspectImage(
    image: string,
    reference: string,
    inspect: DockerInspect = dockerInspect,
): Snapshot {
    const resolvedReference = reference.startsWith('sha256:')
        ? `${image}@${reference}`
        : `${image}:${reference}`;
    const snapshot: Snapshot = { digest: null, sizes: {} };

    try {
        const descriptor = record(inspect(resolvedReference, 'manifest'));

        if (!descriptor || !isDigest(descriptor.digest)) {
            throw new Error('Registry descriptor is missing a valid digest');
        }

        snapshot.digest = descriptor.digest;

        const addPlatform = (digest: string, platform: string): void => {
            if (Object.hasOwn(snapshot.sizes, platform)) {
                console.warn(`Skipping duplicate registry platform: ${platform}`);
                return;
            }

            try {
                snapshot.sizes[platform] = compressedLayerBytes(inspect(`${image}@${digest}`, 'raw'));
            } catch {
                console.warn(`Registry layer sizes unavailable for ${platform}`);
            }
        };

        if (Array.isArray(descriptor.manifests)) {
            for (const entry of descriptor.manifests) {
                const child = record(entry);

                if (!child || !isDigest(child.digest) ||
                    !imageManifestTypes.has(String(child.mediaType)) ||
                    record(child.annotations)?.['vnd.docker.reference.type'] === 'attestation-manifest') {
                    continue;
                }

                const platform = platformName(child.platform);

                if (platform) {
                    addPlatform(child.digest, platform);
                }
            }
        } else {
            const platform = platformName(inspect(`${image}@${snapshot.digest}`, 'config'));

            if (platform) {
                addPlatform(snapshot.digest, platform);
            }
        }
    } catch {
        console.warn(`Registry size unavailable for ${resolvedReference}`);
    }

    return snapshot;
}

export function formatBytes(bytes: number | undefined): string {
    if (bytes === undefined) {
        return '—';
    }

    const units = ['B', 'KB', 'MB', 'GB', 'TB', 'PB'];
    let size = Math.abs(bytes);
    let unit = 0;

    while (size >= 1000 && unit < units.length - 1) {
        size /= 1000;
        unit += 1;
    }

    const sign = bytes < 0 ? '-' : '';
    return `${sign}${size.toFixed(unit === 0 ? 0 : 1)} ${units[unit]}`;
}

export function renderSnapshot(snapshot: Snapshot): string {
    const platforms = Object.keys(snapshot.sizes).sort();

    return [
        `Digest: ${snapshot.digest ?? 'unavailable'}`,
        ...platforms.map(platform => `${platform}: ${formatBytes(snapshot.sizes[platform])}`),
        ...(platforms.length === 0 ? ['Image size unavailable'] : []),
    ].join('\n');
}

function change(oldSize: number | undefined, newSize: number | undefined): string {
    if (oldSize === undefined || newSize === undefined || oldSize === 0) {
        return '—';
    }

    if (oldSize === newSize) {
        return 'Unchanged';
    }

    const percent = Math.abs((newSize - oldSize) / oldSize) * 100;
    return `${percent.toFixed(1)}% ${newSize < oldSize ? 'smaller' : 'larger'}`;
}

export function renderComparison(previous: Snapshot, current: Snapshot, label = 'latest'): string {
    const platforms = [...new Set([...Object.keys(previous.sizes), ...Object.keys(current.sizes)])].sort();
    const rows = platforms.map((platform) => {
        const oldSize = previous.sizes[platform];
        const newSize = current.sizes[platform];
        const difference = oldSize === undefined || newSize === undefined
            ? undefined
            : newSize - oldSize;

        return `| ${platform} | ${formatBytes(oldSize)} | ${formatBytes(newSize)} | ${formatBytes(difference)} | ${change(oldSize, newSize)} |`;
    });

    return [
        '## GHCR image size comparison',
        '',
        `Previous (${label}): \`${previous.digest ?? 'unavailable'}\``,
        '',
        `Published: \`${current.digest ?? 'unavailable'}\``,
        '',
        '| Platform | Previous size | Published size | Difference | Change |',
        '| --- | ---: | ---: | ---: | --- |',
        ...rows,
        '',
        'Sizes use decimal units (1 KB = 1,000 bytes) and are the sum of compressed registry layer descriptor bytes per platform. Excludes manifests, config blobs, attestations and shared-layer deduplication across platforms. Cached pulls may transfer less; unpacked disk usage is different.',
        '',
    ].join('\n');
}

function main(): void {
    const args = process.argv.slice(2);
    const jsonOnly = args.includes('--json');
    const [imageArgument, refArgument] = args.filter(arg => arg !== '--json');

    if (!imageArgument) {
        throw new Error('Usage: bun image-size.ts <image> [tag-or-digest] [--json]');
    }

    const [image, reference] = parseReference(imageArgument, refArgument);
    const snapshot = inspectImage(image, reference);
    const json = JSON.stringify(snapshot);

    if (process.env.GITHUB_OUTPUT) {
        appendFileSync(process.env.GITHUB_OUTPUT, `snapshot=${json}\n`);
    }

    if (process.env.BASELINE && process.env.GITHUB_STEP_SUMMARY) {
        const baseline = JSON.parse(process.env.BASELINE) as Snapshot;
        appendFileSync(
            process.env.GITHUB_STEP_SUMMARY,
            renderComparison(baseline, snapshot, process.env.BASELINE_LABEL),
        );
    }

    console.log(jsonOnly ? json : renderSnapshot(snapshot));
}

if (import.meta.main) {
    main();
}
