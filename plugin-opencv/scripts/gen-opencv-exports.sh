#!/usr/bin/env bash
# Generates exports/<abi>.txt: the OpenCV symbols that libnsopencv.so exports (everything else is garbage collected).
#
#   scripts/gen-opencv-exports.sh [abi...]          default: arm64-v8a armeabi-v7a x86_64
#   EXTRA_OBJECTS="a.o b.a" scripts/gen-opencv-exports.sh   also scan these objects / static libraries (a native lib built elsewhere)
#
# The consumers (scripts/consumers/CMakeLists.txt) are compiled for each ABI, in Release (-O2) and Debug (-O0): at -O0 more inline
# OpenCV code stays an out of line call, so a debug build of a consumer needs symbols the release one does not. The result is the
# union of the OpenCV symbols they leave undefined. A consumer failing to link against libnsopencv.so with
# "undefined symbol: cv::..." means its sources changed: run this script again and rebuild the aar.
# Mangled names differ between 32 bit and 64 bit ABIs (size_t), hence one file per ABI.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
REPO="$(cd "$ROOT/.." && pwd)"
export ANDROID_HOME="${ANDROID_HOME:-$HOME/Library/Android/sdk}"
NDK_VERSION=27.3.13750724
NDK="$ANDROID_HOME/ndk/$NDK_VERSION"
CMAKE_DIR="$ANDROID_HOME/cmake/3.22.1/bin"
LLVM="$NDK/toolchains/llvm/prebuilt/$(ls "$NDK/toolchains/llvm/prebuilt" | head -n 1)/bin"
[[ -d "$NDK" ]] || { echo "NDK $NDK_VERSION missing in $ANDROID_HOME/ndk" >&2; exit 1; }
[[ -x "$CMAKE_DIR/cmake" ]] || { echo "CMake 3.22.1 missing in $ANDROID_HOME/cmake" >&2; exit 1; }

ABIS=("$@")
[[ ${#ABIS[@]} -gt 0 ]] || ABIS=(arm64-v8a armeabi-v7a x86_64)

for ABI in "${ABIS[@]}"; do
    ARCHIVES=("$REPO/opencv/android/staticlibs/$ABI"/libopencv_{core,imgproc,photo}.a)
    if [[ "$ABI" == arm64-v8a ]]; then
        ARCHIVES+=("$REPO/opencv/android/3rdparty/libs/$ABI"/libkleidicv{,_hal,_thread}.a)
    fi
    WORK="$ROOT/build/consumers/$ABI"
    mkdir -p "$WORK"
    OBJECTS=()
    for TYPE in Release Debug; do
        BUILD="$WORK/$TYPE"
        "$CMAKE_DIR/cmake" -S "$ROOT/scripts/consumers" -B "$BUILD" -G Ninja -DCMAKE_MAKE_PROGRAM="$CMAKE_DIR/ninja" \
            -DCMAKE_TOOLCHAIN_FILE="$NDK/build/cmake/android.toolchain.cmake" -DANDROID_ABI="$ABI" -DANDROID_PLATFORM=android-24 \
            -DANDROID_STL=c++_shared -DCMAKE_BUILD_TYPE="$TYPE" > "$WORK/$TYPE.log" 2>&1 || { tail -n 20 "$WORK/$TYPE.log" >&2; exit 1; }
        "$CMAKE_DIR/cmake" --build "$BUILD" >> "$WORK/$TYPE.log" 2>&1 || { tail -n 30 "$WORK/$TYPE.log" >&2; exit 1; }
        while IFS= read -r FILE; do OBJECTS+=("$FILE"); done < <(find "$BUILD" -name '*.o' -not -path '*/CMakeFiles/[0-9]*' -not -name 'CMake*CompilerId.o')
    done
    # shellcheck disable=SC2206
    OBJECTS+=(${EXTRA_OBJECTS:-})

    mkdir -p "$ROOT/exports"
    "$LLVM/llvm-nm" -u "${OBJECTS[@]}" 2>/dev/null | awk '$1 == "U" { print $2 }' | LC_ALL=C sort -u > "$WORK/undefined.txt"
    "$LLVM/llvm-nm" -g --defined-only "${ARCHIVES[@]}" 2>/dev/null | awk 'NF == 3 && $2 ~ /^[TDBRVWu]$/ { print $3 }' | LC_ALL=C sort -u > "$WORK/defined.txt"
    LC_ALL=C comm -12 "$WORK/undefined.txt" "$WORK/defined.txt" > "$ROOT/exports/$ABI.txt"
    echo "$ABI: $(wc -l < "$ROOT/exports/$ABI.txt" | tr -d ' ') symbols in exports/$ABI.txt (${#OBJECTS[@]} objects)"
done
