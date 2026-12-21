#!/usr/bin/env bash
# Resolve a registry reference and sum compressed layer descriptor bytes per platform.
set -euo pipefail

image="${1:?registry image repository required}"
reference="${2:?tag or digest required}"
ref="$image:$reference"
if [[ "$reference" == sha256:* ]]; then
    ref="$image@$reference"
fi

empty_snapshot='{"digest":null,"sizes":{}}'
if ! index=$(docker buildx imagetools inspect --format '{{json .Manifest}}' "$ref"); then
    echo "Registry size unavailable for $ref" >&2
    printf '%s\n' "$empty_snapshot"
    exit 0
fi

digest=$(jq -er '.digest | select(type == "string" and startswith("sha256:"))' <<< "$index")
sizes='{}'

# Normalize default CPU variants so single-manifest and index results can match.
platform_filter='
    select(.os != null and .architecture != null and .os != "unknown" and .architecture != "unknown")
    | .os + "/" + .architecture +
        (if ((.variant // "") == "" or
             (.architecture == "arm64" and .variant == "v8") or
             (.architecture == "amd64" and .variant == "v1"))
         then "" else "/" + .variant end)
'

record_size() {
    local manifest_digest="$1" platform="$2" manifest bytes
    if ! manifest=$(docker buildx imagetools inspect --raw "$image@$manifest_digest"); then
        echo "Registry layer sizes unavailable for $platform" >&2
        return 0
    fi

    if ! bytes=$(jq -er '
        if (.layers | type) == "array" and all(.layers[]; (.size | type) == "number" and .size >= 0)
        then ([.layers[].size] | add // 0)
        else error("Invalid image layers") end
    ' <<< "$manifest"); then
        echo "Invalid layer data for $platform" >&2
        return 0
    fi

    sizes=$(jq -c --arg platform "$platform" --argjson bytes "$bytes" '. + {($platform): $bytes}' <<< "$sizes")
}

if jq -e '(.manifests | type) == "array"' <<< "$index" >/dev/null; then
    while IFS=$'\t' read -r child platform; do
        record_size "$child" "$platform"
    done < <(jq -r '
        .manifests[]
        | select(.annotations["vnd.docker.reference.type"] != "attestation-manifest")
        | select(.mediaType == "application/vnd.oci.image.manifest.v1+json" or
                 .mediaType == "application/vnd.docker.distribution.manifest.v2+json")
        | [ .digest, (.platform | '"$platform_filter"') ]
        | select(length == 2) | @tsv
    ' <<< "$index")
else
    if config=$(docker buildx imagetools inspect --format '{{json .Image}}' "$image@$digest") &&
        platform=$(jq -er "$platform_filter" <<< "$config"); then
        record_size "$digest" "$platform"
    else
        echo "Image platform unavailable for $ref" >&2
    fi
fi

jq -cn --arg digest "$digest" --argjson sizes "$sizes" '{digest: $digest, sizes: $sizes}'
