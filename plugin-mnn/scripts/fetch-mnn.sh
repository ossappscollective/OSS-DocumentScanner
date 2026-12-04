#!/usr/bin/env bash
# Download the official MNN prebuilt release for a platform and verify its SHA256.
# Output: build/mnn/<platform>/  (gitignored)
#
#   scripts/fetch-mnn.sh macos|ios|android [--dest dir]
#
# Prebuilt binaries are only for the spike (full op set, CPU + GPU backends).
# A trimmed build from source is a later step, once the size budget matters.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
MNN_VERSION=3.6.2

PLATFORM="${1:-}"
case "$PLATFORM" in
    macos)   ASSET="mnn_${MNN_VERSION}_macos_x64_arm82_cpu_opencl_metal.zip"; SHA=827ad7930e1a13170e6a9bf904f1dbc8c0457c66624e32818ee11494fbf5a0e5 ;;
    ios)     ASSET="mnn_${MNN_VERSION}_ios_armv82_cpu_metal.zip"; SHA=e095b387a85339d3926ba090e2d48fa2303a43f11e1cb3115f91b77174c9b9dd ;;
    android) ASSET="mnn_${MNN_VERSION}_android_armv7_armv8_cpu_opencl_vulkan.zip"; SHA=0b4cc255964de1e3ac8dce75dce316699a0a28b914ecacb7bea8465666858ece ;;
    *) echo "usage: $0 macos|ios|android [--dest dir]" >&2; exit 1 ;;
esac
DEST="$ROOT/build/mnn/$PLATFORM"
[[ "${2:-}" == "--dest" ]] && DEST="$3"

if [[ -d "$DEST" ]] && [[ -n "$(ls -A "$DEST" 2>/dev/null)" ]]; then
    echo "ok      $DEST already populated"
    exit 0
fi

TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
curl -fsSL --retry 3 -o "$TMP/mnn.zip" "https://github.com/alibaba/MNN/releases/download/${MNN_VERSION}/$ASSET"
ACTUAL="$(shasum -a 256 "$TMP/mnn.zip" | cut -d' ' -f1)"
[[ "$ACTUAL" == "$SHA" ]] || { echo "sha256 mismatch: expected $SHA got $ACTUAL" >&2; exit 1; }
mkdir -p "$DEST"
unzip -q "$TMP/mnn.zip" -d "$DEST"
echo "done    $DEST"
