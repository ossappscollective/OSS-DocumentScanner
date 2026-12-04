#!/usr/bin/env bash
# MNN for iOS, CPU backend only (no Metal), from MNN's own CMake iOS toolchain.
# Static output (iOS demo): build/mnn-ios/<target>/{include,lib/libMNN.a}  (gitignored)
#
#   scripts/build-mnn-ios.sh device       arm64 iphoneos
#   scripts/build-mnn-ios.sh sim          arm64 iphonesimulator (Apple silicon Mac)
#   scripts/build-mnn-ios.sh prebuilt     official release (fetch-mnn.sh ios), device only, CPU + Metal, no simulator slice
#   scripts/build-mnn-ios.sh xcframework  dynamic MNN.xcframework (device + simulator) for the NativeScript plugin,
#                                         written to platforms/ios/MNN.xcframework
#
# The MNN sources are cloned into build/MNN-src at the pinned tag.
# MNN_CMAKE_ARGS adds extra cmake arguments, e.g. MNN_CMAKE_ARGS="-DMNN_SME2=OFF".
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
MNN_TAG=3.6.2
MNN_COMMIT=7e3c6fb5225d3ccf22807ee641332669df34650d
SOURCE="$ROOT/build/MNN-src"
DEPLOYMENT_TARGET=16.0

TARGET="${1:-}"
case "$TARGET" in
    device|sim|prebuilt|xcframework) ;;
    *) echo "usage: $0 device|sim|prebuilt|xcframework" >&2; exit 1 ;;
esac
DEST="$ROOT/build/mnn-ios/$TARGET"

if [[ "$TARGET" == prebuilt ]]; then
    "$ROOT/scripts/fetch-mnn.sh" ios
    FRAMEWORK="$(echo "$ROOT"/build/mnn/ios/*/Static/MNN.framework 2>/dev/null | cut -d' ' -f1)"
    [[ -d "$FRAMEWORK" ]] || FRAMEWORK="$(find "$ROOT/build/mnn/ios" -type d -name MNN.framework | head -n 1)"
    [[ -d "$FRAMEWORK" ]] || { echo "no MNN.framework under build/mnn/ios" >&2; exit 1; }
    rm -rf "$DEST"
    mkdir -p "$DEST/lib" "$DEST/include"
    cp -RL "$FRAMEWORK/Headers" "$DEST/include/MNN"
    cp -L "$FRAMEWORK/MNN" "$DEST/lib/libMNN.a"
    echo "done    $DEST (from $FRAMEWORK)"
    exit 0
fi

if [[ ! -d "$SOURCE/.git" ]]; then
    git clone --depth 1 --branch "$MNN_TAG" https://github.com/alibaba/MNN "$SOURCE"
fi
ACTUAL="$(git -C "$SOURCE" rev-parse HEAD)"
[[ "$ACTUAL" == "$MNN_COMMIT" ]] || { echo "MNN-src is at $ACTUAL, expected $MNN_COMMIT ($MNN_TAG)" >&2; exit 1; }

# build_slice <build dir> <OS64|SIMULATOR64> <SME2 ON|OFF> <shared ON|OFF> [arch, default arm64]
build_slice() {
    local build="$1" platform="$2" sme2="$3" shared="$4" arch="${5:-arm64}" arm82=ON framework=OFF
    [[ "$arch" == arm64 ]] || arm82=OFF
    [[ "$shared" == ON ]] && framework=ON
    rm -rf "$build"
    mkdir -p "$build"
    # shellcheck disable=SC2086
    cmake -S "$SOURCE" -B "$build" \
        -DCMAKE_BUILD_TYPE=Release \
        -DCMAKE_TOOLCHAIN_FILE="$SOURCE/cmake/ios.toolchain.cmake" \
        -DPLATFORM="$platform" -DARCHS="$arch" -DDEPLOYMENT_TARGET="$DEPLOYMENT_TARGET" -DENABLE_BITCODE=0 \
        -DMNN_BUILD_SHARED_LIBS="$shared" -DMNN_AAPL_FMWK="$framework" -DMNN_SEP_BUILD=OFF -DMNN_USE_THREAD_POOL=OFF \
        -DMNN_ARM82="$arm82" -DMNN_SME2="$sme2" -DMNN_METAL=OFF -DMNN_OPENCL=OFF -DMNN_VULKAN=OFF \
        -DMNN_BUILD_TOOLS=OFF -DMNN_BUILD_CONVERTER=OFF -DMNN_BUILD_DEMO=OFF -DMNN_BUILD_TEST=OFF -DMNN_BUILD_BENCHMARK=OFF \
        ${MNN_CMAKE_ARGS:-} >/dev/null
    cmake --build "$build" --target MNN -j "$(sysctl -n hw.ncpu)"
}

if [[ "$TARGET" == xcframework ]]; then
    # MNN registers its ops from static initializers, which a static library only keeps with -force_load.
    # A dynamic framework needs nothing from the app project, so this is what the NativeScript plugin ships.
    # SME2 kernels would only add size on the simulator, which runs on the Mac CPU
    XCFRAMEWORK="$ROOT/platforms/ios/MNN.xcframework"
    FRAMEWORK_ARGS=()
    for SLICE in device sim; do
        if [[ "$SLICE" == device ]]; then PLATFORM=OS64; SME2=ON; else PLATFORM=SIMULATOR64; SME2=OFF; fi
        BUILD="$ROOT/build/mnn-ios-cmake/framework-$SLICE"
        build_slice "$BUILD" "$PLATFORM" "$SME2" ON
        FRAMEWORK="$BUILD/MNN.framework"
        [[ -d "$FRAMEWORK" ]] || FRAMEWORK="$(find "$BUILD" -type d -name MNN.framework | head -n 1)"
        [[ -d "$FRAMEWORK" ]] || { echo "no MNN.framework built in $BUILD" >&2; exit 1; }
        if [[ "$SLICE" == sim ]]; then
            # Intel simulators need x86_64 too; the app target builds it and opencv/tesseract already ship it
            BUILD_X86="$ROOT/build/mnn-ios-cmake/framework-sim-x86_64"
            build_slice "$BUILD_X86" SIMULATOR64 OFF ON x86_64
            FRAMEWORK_X86="$(find "$BUILD_X86" -type d -name MNN.framework | head -n 1)"
            [[ -d "$FRAMEWORK_X86" ]] || { echo "no MNN.framework built in $BUILD_X86" >&2; exit 1; }
            lipo -create "$FRAMEWORK/MNN" "$FRAMEWORK_X86/MNN" -output "$FRAMEWORK/MNN"
        fi
        strip -x "$FRAMEWORK/MNN"
        # CMake leaves these out and an embedded framework without MinimumOSVersion is rejected by App Store validation
        /usr/libexec/PlistBuddy -c "Set :CFBundleName MNN" -c "Add :MinimumOSVersion string $DEPLOYMENT_TARGET" "$FRAMEWORK/Info.plist"
        FRAMEWORK_ARGS+=(-framework "$FRAMEWORK")
    done
    rm -rf "$XCFRAMEWORK"
    mkdir -p "$(dirname "$XCFRAMEWORK")"
    xcodebuild -create-xcframework "${FRAMEWORK_ARGS[@]}" -output "$XCFRAMEWORK"
    echo "done    $XCFRAMEWORK"
    exit 0
fi

if [[ "$TARGET" == device ]]; then PLATFORM=OS64; SME2=ON; else PLATFORM=SIMULATOR64; SME2=OFF; fi
BUILD="$ROOT/build/mnn-ios-cmake/$TARGET"
build_slice "$BUILD" "$PLATFORM" "$SME2" OFF

rm -rf "$DEST"
mkdir -p "$DEST/lib" "$DEST/include"
cp "$BUILD/libMNN.a" "$DEST/lib/libMNN.a"
cp -R "$SOURCE/include/MNN" "$DEST/include/MNN"
echo "done    $DEST"
