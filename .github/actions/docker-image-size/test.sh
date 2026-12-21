#!/usr/bin/env bash
# Exercise registry size reporting without Docker or external registry credentials.
set -euo pipefail

root=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT

cat > "$tmp/docker" <<'MOCK'
#!/usr/bin/env bash
set -euo pipefail

case "$*" in
    *"{{json .Manifest}}"*"example/test:latest")
        printf '%s\n' '{"digest":"sha256:old","manifests":[{"digest":"sha256:old-arm","mediaType":"application/vnd.oci.image.manifest.v1+json","platform":{"os":"linux","architecture":"arm64","variant":"v8"}},{"digest":"sha256:old-amd","mediaType":"application/vnd.oci.image.manifest.v1+json","platform":{"os":"linux","architecture":"amd64"}},{"digest":"sha256:attestation","mediaType":"application/vnd.oci.image.manifest.v1+json","platform":{"os":"unknown","architecture":"unknown"},"annotations":{"vnd.docker.reference.type":"attestation-manifest"}}]}'
        ;;
    *"{{json .Manifest}}"*"example/test@sha256:new")
        printf '%s\n' '{"digest":"sha256:new","mediaType":"application/vnd.oci.image.manifest.v1+json"}'
        ;;
    *"{{json .Image}}"*"example/test@sha256:new")
        printf '%s\n' '{"os":"linux","architecture":"arm64"}'
        ;;
    *"--raw"*"example/test@sha256:old-arm")
        printf '%s\n' '{"config":{"size":10},"layers":[{"size":1048576},{"size":3145728}]}'
        ;;
    *"--raw"*"example/test@sha256:old-amd")
        printf '%s\n' '{"layers":[{"size":8388608}]}'
        ;;
    *"--raw"*"example/test@sha256:new")
        printf '%s\n' '{"layers":[{"size":2097152}]}'
        ;;
    *)
        echo "Unexpected or missing manifest: $*" >&2
        exit 1
        ;;
esac
MOCK
chmod +x "$tmp/docker"
export PATH="$tmp:$PATH"

old=$(bash "$root/inspect.sh" example/test latest)
new=$(bash "$root/inspect.sh" example/test sha256:new)
missing=$(bash "$root/inspect.sh" example/test missing)

jq -e '.digest == "sha256:old" and .sizes == {"linux/arm64":4194304,"linux/amd64":8388608}' <<< "$old" >/dev/null
jq -e '.digest == "sha256:new" and .sizes == {"linux/arm64":2097152}' <<< "$new" >/dev/null
jq -e '.digest == null and .sizes == {}' <<< "$missing" >/dev/null

report=$(bash "$root/summary.sh" "$old" "$new" latest)
grep -Fq '| linux/arm64 | 4 | 2 | -2 | 50% smaller |' <<< "$report"
grep -Fq '| linux/amd64 | 8 | — | — | — |' <<< "$report"
report=$(bash "$root/summary.sh" "$new" "$old" latest)
grep -Fq '| linux/arm64 | 2 | 4 | 2 | 100% larger |' <<< "$report"
report=$(bash "$root/summary.sh" "$missing" "$new" latest)
grep -Fq '| linux/arm64 | — | 2 | — | — |' <<< "$report"
printf '%s\n' 'Registry size tests passed.'
