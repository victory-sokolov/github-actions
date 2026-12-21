import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
    compressedLayerBytes,
    inspectImage,
    parseReference,
    renderComparison,
    type DockerInspect,
} from './image-size.ts';

const oldDigest = `sha256:${'a'.repeat(64)}`;
const armDigest = `sha256:${'b'.repeat(64)}`;
const amdDigest = `sha256:${'c'.repeat(64)}`;
const attestation = `sha256:${'d'.repeat(64)}`;
const newDigest = `sha256:${'e'.repeat(64)}`;
const image = 'ghcr.io/example/test';
const mediaType = 'application/vnd.oci.image.manifest.v1+json';
const mib = 1024 ** 2;

function mockRegistry(): DockerInspect {
    const responses = new Map<string, unknown>([
        [`manifest:${image}:latest`, {
            digest: oldDigest,
            manifests: [
                { digest: armDigest, mediaType, platform: { os: 'linux', architecture: 'arm64', variant: 'v8' } },
                { digest: amdDigest, mediaType, platform: { os: 'linux', architecture: 'amd64' } },
                { digest: attestation, mediaType, platform: { os: 'unknown', architecture: 'unknown' },
                    annotations: { 'vnd.docker.reference.type': 'attestation-manifest' } },
            ],
        }],
        [`raw:${image}@${armDigest}`, { config: { size: 10 }, layers: [{ size: mib }, { size: 3 * mib }] }],
        [`raw:${image}@${amdDigest}`, { layers: [{ size: 8 * mib }] }],
        [`manifest:${image}@${newDigest}`, { digest: newDigest, mediaType }],
        [`config:${image}@${newDigest}`, { os: 'linux', architecture: 'arm64' }],
        [`raw:${image}@${newDigest}`, { layers: [{ size: 2 * mib }] }],
    ]);

    return (reference, inspection) => {
        const key = `${inspection}:${reference}`;

        if (!responses.has(key)) {
            throw new Error(`Unexpected or missing manifest: ${key}`);
        }

        return responses.get(key);
    };
}

test('resolves multi-platform image sizes and excludes registry attestations', () => {
    const old = inspectImage(image, 'latest', mockRegistry());

    assert.deepEqual(old, {
        digest: oldDigest,
        sizes: { 'linux/arm64': 4 * mib, 'linux/amd64': 8 * mib },
    });
});

test('inspects single-platform image by immutable digest and compares matching architecture', () => {
    const old = inspectImage(image, 'latest', mockRegistry());
    const current = inspectImage(image, newDigest, mockRegistry());

    assert.deepEqual(current, { digest: newDigest, sizes: { 'linux/arm64': 2 * mib } });
    assert.match(renderComparison(old, current), /\| linux\/arm64 \| 4\.0 \| 2\.0 \| -2\.0 \| 50\.0% smaller \|/);
    assert.match(renderComparison(old, current), /\| linux\/amd64 \| 8\.0 \| — \| — \| — \|/);
    assert.match(renderComparison(current, old), /\| linux\/arm64 \| 2\.0 \| 4\.0 \| 2\.0 \| 100\.0% larger \|/);
});

test('shows new image bytes without percentage when no previous image exists', () => {
    const missing = inspectImage(image, 'missing', mockRegistry());
    const current = inspectImage(image, newDigest, mockRegistry());

    assert.deepEqual(missing, { digest: null, sizes: {} });
    assert.match(renderComparison(missing, current), /\| linux\/arm64 \| — \| 2\.0 \| — \| — \|/);
});

test('rejects invalid descriptor sizes instead of silently reporting zero', () => {
    assert.equal(compressedLayerBytes({ layers: [{ size: 1 }, { size: 2 }] }), 3);
    assert.throws(() => compressedLayerBytes({ layers: [{ size: -1 }] }));
    assert.throws(() => compressedLayerBytes({ layers: [{ size: '123' }] }));
    assert.throws(() => compressedLayerBytes({}));
});

test('supports tag, digest, registry port and implicit latest references', () => {
    assert.deepEqual(parseReference(image), [image, 'latest']);
    assert.deepEqual(parseReference(`${image}:stable`), [image, 'stable']);
    assert.deepEqual(parseReference(`${image}@${newDigest}`), [image, newDigest]);
    assert.deepEqual(parseReference('localhost:5000/test'), ['localhost:5000/test', 'latest']);
    assert.deepEqual(parseReference(image, 'stable'), [image, 'stable']);
});
