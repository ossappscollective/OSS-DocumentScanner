#!/usr/bin/env bash
# Download PP-OCR MNN models (and rec dictionaries) listed in models/manifest.json
# and verify their SHA256. Existing files with a matching hash are kept.
#
#   scripts/fetch-models.sh multi_PP-OCRv6_det_tiny multi_PP-OCRv6_rec_tiny [--dest dir]
#   scripts/fetch-models.sh --list
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
MANIFEST="$ROOT/models/manifest.json"
DEST="$ROOT/models/cache"
NAMES=()

while [[ $# -gt 0 ]]; do
    case "$1" in
        --dest) DEST="$2"; shift 2 ;;
        --list) jq -r '.models | to_entries[] | "\(.key)\t\(.value.kind)"' "$MANIFEST"; exit 0 ;;
        *) NAMES+=("$1"); shift ;;
    esac
done
[[ ${#NAMES[@]} -gt 0 ]] || { echo "usage: $0 <model name>... [--dest dir] | --list" >&2; exit 1; }

BASE_URL="$(jq -r .baseUrl "$MANIFEST")"

fetch() { # <relative path> <sha256>
    local path="$1" sha="$2" target="$DEST/$(basename "$1")"
    if [[ -f "$target" ]] && [[ "$(shasum -a 256 "$target" | cut -d' ' -f1)" == "$sha" ]]; then
        echo "ok      $(basename "$target")"
        return
    fi
    mkdir -p "$DEST"
    echo "get     $(basename "$target")"
    curl -fsSL --retry 3 -o "$target.part" "$BASE_URL$path"
    local actual
    actual="$(shasum -a 256 "$target.part" | cut -d' ' -f1)"
    if [[ "$actual" != "$sha" ]]; then
        rm -f "$target.part"
        echo "sha256 mismatch for $path: expected $sha got $actual" >&2
        exit 1
    fi
    mv "$target.part" "$target"
}

for name in "${NAMES[@]}"; do
    entry="$(jq -e --arg n "$name" '.models[$n]' "$MANIFEST")" || { echo "unknown model: $name" >&2; exit 1; }
    fetch "$(jq -r .path <<<"$entry")" "$(jq -r .sha256 <<<"$entry")"
    if [[ "$(jq -r '.dict // empty' <<<"$entry")" != "" ]]; then
        fetch "$(jq -r .dict.path <<<"$entry")" "$(jq -r .dict.sha256 <<<"$entry")"
    fi
done
