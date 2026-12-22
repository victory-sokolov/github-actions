/** Verify a tagged package and its GitHub release, or recover an incomplete publication. */
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const registry = "https://npm.pkg.github.com";

type Result = { status: number | null; stdout: string; stderr: string };

type Runner = (command: string, args: string[], input?: string) => Result;

export function releaseNotes(changelog: string, version: string): string {
    const sections = changelog.split(/(?=^#{1,2} )/m);
    const section = sections.find((part) => {
        const heading = part.split("\n")[0];
        const match = heading.match(/^#{1,2} \[?(\d+\.\d+\.\d+)\]?(?:[ (]|$)/);

        return match?.[1] === version;
    });

    if (!section?.trim()) throw new Error(`Missing changelog for ${version}`);

    return section.trim();
}

function check(result: Result, message: string): string {
    if (result.status !== 0) throw new Error(`${message}: ${result.stderr}`);

    return result.stdout.trim();
}

export function packageExists(run: Runner, name: string, version: string): boolean {
    const result = run("npm", [
        "view",
        `${name}@${version}`,
        "version",
        "--registry",
        registry,
        "--json",
    ]);

    if (result.status !== 0) {
        if (/\bE404\b/.test(result.stderr)) return false;

        check(result, "GitHub Packages lookup failed");
    }

    if (!result.stdout.trim()) throw new Error("Empty registry version response");
    if (JSON.parse(result.stdout) !== version) throw new Error("Unexpected registry version");

    return true;
}

type Release = { body: string | null; draft: boolean };

function getRelease(run: Runner, repository: string, tag: string): Release | undefined {
    const result = run("gh", ["api", `repos/${repository}/releases/tags/${tag}`]);

    if (result.status !== 0 && /\bHTTP 404\b/.test(result.stderr)) return undefined;

    return JSON.parse(check(result, "GitHub release lookup failed")) as Release;
}

export function ensureRelease(
    run: Runner,
    repository: string,
    name: string,
    version: string,
    notes: string,
    recover: boolean,
): void {
    const tag = `v${version}`;
    const existing = getRelease(run, repository, tag);

    if (existing?.draft) throw new Error(`Release ${tag} is a draft; review it before publishing`);

    if (!packageExists(run, name, version)) {
        if (!recover) {
            throw new Error(`Missing package ${name}@${version}; manually recover ${tag}`);
        }

        check(
            run("npm", [
                "publish",
                "--registry",
                registry,
                "--access",
                "restricted",
                "--ignore-scripts",
            ]),
            "Private package publication failed",
        );

        if (!packageExists(run, name, version)) {
            throw new Error("Published package could not be verified");
        }
    }

    if (!existing?.body?.trim()) {
        if (!recover) throw new Error(`Missing release notes for ${tag}; manually recover ${tag}`);

        const args = existing
            ? ["release", "edit", tag, "--repo", repository, "--notes-file", "-"]
            : [
                  "release",
                  "create",
                  tag,
                  "--repo",
                  repository,
                  "--verify-tag",
                  "--title",
                  tag,
                  "--notes-file",
                  "-",
              ];

        check(run("gh", args, notes), "GitHub release update failed");

        if (!getRelease(run, repository, tag)?.body?.trim()) {
            throw new Error("Release notes could not be verified");
        }
    }

    console.log(`Verified ${name}@${version} in GitHub Packages and GitHub Release ${tag}`);
}

function main(): void {
    const [mode, directory = "."] = process.argv.slice(2);
    const repository = process.env.GITHUB_REPOSITORY;

    if (!repository || !["preflight", "verify", "recover"].includes(mode)) {
        throw new Error("Expected preflight, verify or recover and GITHUB_REPOSITORY");
    }

    if (!process.env.NODE_AUTH_TOKEN) {
        throw new Error("Configure a GitHub Packages publish token before publication");
    }

    const cwd = resolve(directory);
    const manifest = JSON.parse(readFileSync(join(cwd, "package.json"), "utf8")) as {
        name: string;
        version: string;
        publishConfig?: { registry?: string; access?: string };
    };

    if (
        !/^\d+\.\d+\.\d+$/.test(manifest.version) ||
        !process.env.PACKAGE_SCOPE ||
        !manifest.name.startsWith(`${process.env.PACKAGE_SCOPE}/`) ||
        manifest.publishConfig?.registry !== registry ||
        manifest.publishConfig.access !== "restricted"
    ) {
        throw new Error("Expected a stable version configured for restricted GitHub Packages publishing");
    }

    const run: Runner = (command, args, input) => {
        const result = spawnSync(command, args, { cwd, encoding: "utf8", input });

        if (result.error) throw result.error;

        return { status: result.status, stdout: result.stdout, stderr: result.stderr };
    };

    const tag = `refs/tags/v${manifest.version}`;
    const tagResult = run("git", ["show-ref", "--verify", "--quiet", tag]);

    if (mode === "preflight" && tagResult.status === 1) return;
    check(tagResult, `Missing or inaccessible release tag ${tag}`);

    const notes = mode === "recover"
        ? releaseNotes(readFileSync(join(cwd, "CHANGELOG.md"), "utf8"), manifest.version)
        : "";

    ensureRelease(run, repository, manifest.name, manifest.version, notes, mode === "recover");
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    main();
}
