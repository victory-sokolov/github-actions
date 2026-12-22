import assert from "node:assert/strict";
import { describe, it } from "bun:test";

import { ensureRelease, packageExists, releaseNotes } from "./release-package.ts";

function mockRegistry(options: { published?: boolean; notes?: string; authError?: boolean } = {}) {
    let published = options.published ?? false;
    let notes = options.notes;
    const calls: string[] = [];

    const run: Parameters<typeof ensureRelease>[0] = (command, args, input) => {
        calls.push([command, ...args].join(" "));

        if (command === "npm" && args[0] === "view") {
            if (options.authError) return { status: 1, stderr: "npm error E401", stdout: "" };
            if (!published) return { status: 1, stderr: "npm error E404", stdout: "" };

            return { status: 0, stdout: JSON.stringify("1.0.0"), stderr: "" };
        }

        if (command === "npm" && args[0] === "publish") {
            published = true;

            return { status: 0, stdout: "", stderr: "" };
        }

        if (command === "gh" && args[0] === "api") {
            return notes === undefined
                ? { status: 1, stdout: "", stderr: "gh: Not Found (HTTP 404)" }
                : { status: 0, stderr: "", stdout: JSON.stringify({ draft: false, body: notes }) };
        }

        if (command === "gh" && args[0] === "release") {
            notes = input;

            return { status: 0, stdout: "", stderr: "" };
        }

        throw new Error("Unexpected command");
    };

    return { run, calls };
}

const repo = "owner/project";
const name = "@scope/project";
const version = "1.0.0";
const notes = "## 1.0.0\n\n### Features\n\n- Initial release";

describe("release verification and recovery", () => {
    it("extracts only the requested changelog version", () => {
        assert.equal(releaseNotes(`${notes}\n\n## 0.9.0\n\nPrevious release`, version), notes);
    });

    it("rejects a missing changelog version", () => {
        assert.throws(() => releaseNotes(notes, "1.0.1"), /Missing changelog/);
    });

    it("verifies an existing package and release without making changes", () => {
        const { run, calls } = mockRegistry({ published: true, notes });

        ensureRelease(run, repo, name, version, notes, false);

        assert.equal(calls.length, 2);
    });

    it("fails verification when the package is missing", () => {
        const { run, calls } = mockRegistry({ notes });

        assert.throws(() => ensureRelease(run, repo, name, version, notes, false), /Missing package/);
        assert.equal(calls.length, 2);
    });

    it("fails verification when release notes are missing", () => {
        const { run } = mockRegistry({ published: true });

        assert.throws(() => ensureRelease(run, repo, name, version, notes, false), /Missing release notes/);
    });

    it("recovers a missing package and GitHub release", () => {
        const { run, calls } = mockRegistry();

        ensureRelease(run, repo, name, version, notes, true);

        assert.equal(calls.filter((call) => call.startsWith("npm publish")).length, 1);
        assert.equal(calls.some((call) => call.startsWith("gh release create v1.0.0")), true);
        assert.equal(calls.some((call) => call.includes("--verify-tag")), true);
    });

    it("does not republish a package when only its release notes are missing", () => {
        const { run, calls } = mockRegistry({ published: true, notes: "" });

        ensureRelease(run, repo, name, version, notes, true);

        assert.equal(calls.some((call) => call.startsWith("npm publish")), false);
        assert.equal(calls.some((call) => call.startsWith("gh release edit v1.0.0")), true);
    });

    it("preserves existing notes when recovering a package", () => {
        const { run, calls } = mockRegistry({ notes: "Existing release notes" });

        ensureRelease(run, repo, name, version, notes, true);

        assert.equal(calls.some((call) => call.startsWith("gh release")), false);
    });

    it("rejects a successful lookup without an exact version", () => {
        assert.throws(() => packageExists(() => ({ status: 0, stdout: "", stderr: "" }), name, version), /Empty registry/);
        assert.throws(() => packageExists(() => ({ status: 0, stdout: '"2.0.0"', stderr: "" }), name, version), /Unexpected registry/);
    });

    it("does not treat authentication errors as missing versions", () => {
        const { run, calls } = mockRegistry({ authError: true });

        assert.throws(() => ensureRelease(run, repo, name, version, notes, true), /E401/);
        assert.equal(calls.length, 2);
    });
});
