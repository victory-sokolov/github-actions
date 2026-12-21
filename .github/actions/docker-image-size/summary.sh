#!/usr/bin/env bash
# Format two registry snapshots as a platform-by-platform size report.
set -euo pipefail

previous="${1:?previous snapshot required}"
current="${2:?current snapshot required}"
label="${3:-latest}"

printf '## GHCR image size comparison\n\n'
printf 'Previous (%s): `%s`\n\n' "$label" "$(jq -r '.digest // "unavailable"' <<< "$previous")"
printf 'Published: `%s`\n\n' "$(jq -r '.digest // "unavailable"' <<< "$current")"
printf '| Platform | Previous (MiB) | Published (MiB) | Difference (MiB) | Change |\n'
printf '| --- | ---: | ---: | ---: | --- |\n'

jq -nr --argjson previous "$previous" --argjson current "$current" '
    def round1: (. * 10 | round) / 10;
    def mib: if . == null then "—" else (. / 1048576 | round1 | tostring) end;
    ($previous.sizes + $current.sizes | keys[]) as $platform
    | $previous.sizes[$platform] as $old
    | $current.sizes[$platform] as $new
    | (if $old == null or $new == null then "—"
       else (($new - $old) | mib) end) as $delta
    | (if $old == null or $new == null or $old == 0 then "—"
       elif $old == $new then "Unchanged"
       else ((((($new - $old) / $old * 100) | fabs | round1) | tostring) + "%" +
          (if $new < $old then " smaller" else " larger" end)) end) as $change
    | "| \($platform) | \($old | mib) | \($new | mib) | \($delta) | \($change) |"
'

printf '\nSizes are the sum of compressed registry layer descriptor bytes for each platform. Excludes manifests, config blobs, attestations and shared-layer deduplication across platforms. A cached pull may transfer less; local unpacked disk usage is different.\n'
