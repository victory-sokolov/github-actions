# GHCR image size reporting

The reusable `docker-ghcr.yml` workflow captures the configured baseline registry tag **before** pushing, then inspects the newly published immutable digest. The GitHub Actions job summary shows compressed layer sizes (B, KB, MB, GB or larger decimal units) per architecture and the absolute and percentage change.

No image download is required. Manifest lists are resolved per platform, and attestations are excluded. This is not a measurement of local unpacked disk usage or actual transfer bytes on a host with cached layers.

The report is enabled by default for all callers. Existing workflows do not need to change.

Optional inputs:

- `report_image_size: false` disables the report.
- `size_baseline_tag: stable` compares with an alternative existing tag instead of `latest`.

If the baseline does not exist (first publish) or cannot be read, the new image size is shown without a percentage comparison. A reporting error never prevents the build, push or downstream deployment.

## Run manually

After logging into the registry if necessary, use the same standalone TypeScript utility:

```sh
bun .github/actions/docker-image-size/image-size.ts ghcr.io/victory-sokolov/llm-mobile:latest
```

It prints the resolved digest and human-readable compressed layer sizes per platform. Add `--json` to retain the raw JSON snapshot with exact byte counts (the action's `snapshot` output is always raw JSON). It uses Docker Buildx for authenticated registry inspection and does not download layers. The publishing workflow executes the same utility before and after the image is pushed, using Bun on the Actions runner only.
