#!/usr/bin/env bash
# Builds the minimal Tesseract + Leptonica static libraries plugin-tesseract can link on iOS (build/tesseract/ios).
#
#   scripts/build-ios-tesseract.sh [--out DIR] [--catalyst on|off] [--lto on|off]
#
# Same recipe as scripts/build-android-tesseract.sh (upstream sources of scripts/native-libs/versions.env, downloaded into build/native-libs):
# Tesseract without the legacy engine (LSTM only), Leptonica without any image codec (so no libpng either), no OpenMP, -Os.
# Output, same names as tesseract/ios (without libpng16-*): lib/lib{tesseract,leptonica}-{ios,sim,catalyst}.a and include/.
#   ios      arm64
#   sim      arm64 + x86_64
#   catalyst arm64 + x86_64 (--catalyst off to skip)
# --lto on: thin LTO bitcode in the archives (smaller, but then only the Xcode that built them can link them), off by default.
#
# Needs cmake, curl and Xcode.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
# shellcheck source=../../scripts/native-libs/lib/common.sh
source "$ROOT/../scripts/native-libs/lib/common.sh"

OUT="$ROOT/build/tesseract/ios"
CATALYST=on
LTO=off
while [[ $# -gt 0 ]]; do
    case "$1" in
        --out) OUT="${2:-}"; shift 2 ;;
        --catalyst) CATALYST="${2:-}"; shift 2 ;;
        --lto) LTO="${2:-}"; shift 2 ;;
        *) die "unknown option $1" ;;
    esac
done
[[ "$CATALYST" == on || "$CATALYST" == off ]] || die "--catalyst on|off"
[[ "$LTO" == on || "$LTO" == off ]] || die "--lto on|off"

require_macos_tools
require_cmd cmake
require_cmd curl
require_cmd lipo

TESS_VERSION="$TESSERACT_DEFAULT_VERSION"
LEPT_VERSION="$(pin_get TESSERACT "$TESS_VERSION" LEPTONICA)"
SRC="$NATIVE_LIBS_WORK/src"
WORK="$ROOT/build/work-ios"
fetch_source() { # fetch_source <name> <url> <version> <sha-key>
    local archive="$NATIVE_LIBS_DL/$1-$3.tar.gz" sha_var="SHA256_$4"
    download "$2" "$archive" "${!sha_var:-}"
    extract_tarball "$archive" "$SRC/$1-$3"
}
fetch_source tesseract "https://github.com/tesseract-ocr/tesseract/archive/refs/tags/$TESS_VERSION.tar.gz" "$TESS_VERSION" "tesseract_$(version_key "$TESS_VERSION")"
fetch_source leptonica "https://github.com/DanBloomberg/leptonica/archive/refs/tags/$LEPT_VERSION.tar.gz" "$LEPT_VERSION" "leptonica_$(version_key "$LEPT_VERSION")"
TESS_SRC="$SRC/tesseract-$TESS_VERSION"
LEPT_SRC="$SRC/leptonica-$LEPT_VERSION"

SIZE_FLAGS="-Os -DNDEBUG -ffunction-sections -fdata-sections -fvisibility=hidden"
[[ "$LTO" == on ]] && SIZE_FLAGS+=" -flto=thin"

# the toolchain arguments are the ones of scripts/native-libs/build-tesseract.sh (apple_toolchain)
# apple_toolchain <ios|sim|catalyst> <arch>
apple_toolchain() {
    local kind="$1" arch="$2"
    TOOLCHAIN_ARGS=(-DCMAKE_TRY_COMPILE_TARGET_TYPE=STATIC_LIBRARY -DCMAKE_SYSTEM_PROCESSOR="$arch")
    case "$kind" in
        ios)
            TOOLCHAIN_ARGS+=(-DCMAKE_SYSTEM_NAME=iOS -DCMAKE_OSX_SYSROOT=iphoneos -DCMAKE_OSX_ARCHITECTURES="$arch" -DCMAKE_OSX_DEPLOYMENT_TARGET="$NATIVE_LIBS_IOS_MIN") ;;
        sim)
            TOOLCHAIN_ARGS+=(-DCMAKE_SYSTEM_NAME=iOS -DCMAKE_OSX_SYSROOT=iphonesimulator -DCMAKE_OSX_ARCHITECTURES="$arch" -DCMAKE_OSX_DEPLOYMENT_TARGET="$NATIVE_LIBS_IOS_MIN") ;;
        catalyst)
            # Mac Catalyst is "macOS SDK + ios-macabi target", see scripts/native-libs/build-tesseract.sh
            local triple="$arch-apple-ios$NATIVE_LIBS_CATALYST_MIN-macabi"
            TOOLCHAIN_ARGS+=(-DCMAKE_SYSTEM_NAME=Darwin -DCMAKE_OSX_SYSROOT="$(xcrun --sdk macosx --show-sdk-path)" -DCMAKE_OSX_ARCHITECTURES="$arch"
                "-DCMAKE_C_FLAGS=-target $triple" "-DCMAKE_CXX_FLAGS=-target $triple" "-DCMAKE_ASM_FLAGS=-target $triple"
                "-DCMAKE_EXE_LINKER_FLAGS=-target $triple" "-DCMAKE_MODULE_LINKER_FLAGS=-target $triple") ;;
    esac
}

# cmake_build <src> <build dir> <prefix> <target, may be empty> [cmake args...]
cmake_build() {
    local src="$1" bld="$2" prefix="$3" target="$4"
    shift 4
    cmake -S "$src" -B "$bld" \
        -DCMAKE_BUILD_TYPE=Release \
        "-DCMAKE_C_FLAGS_RELEASE=$SIZE_FLAGS" "-DCMAKE_CXX_FLAGS_RELEASE=$SIZE_FLAGS -fvisibility-inlines-hidden" \
        -DBUILD_SHARED_LIBS=OFF -DCMAKE_POSITION_INDEPENDENT_CODE=ON -DCMAKE_POLICY_VERSION_MINIMUM=3.5 \
        -DCMAKE_INSTALL_PREFIX="$prefix" "${TOOLCHAIN_ARGS[@]}" "$@" >"$bld.configure.log" 2>&1 \
        || { tail -n 40 "$bld.configure.log" >&2; die "configure failed for $src (log: $bld.configure.log)"; }
    cmake --build "$bld" --parallel "$JOBS" ${target:+--target "$target"} >"$bld.build.log" 2>&1 \
        || { tail -n 60 "$bld.build.log" >&2; die "build failed for $src (log: $bld.build.log)"; }
}

# build_slice <label> <kind> <arch>: libtesseract.a and libleptonica.a into $WORK/<label>/prefix/lib
build_slice() {
    local label="$1" root="$WORK/$1"
    apple_toolchain "$2" "$3"
    rm -rf "$root"
    mkdir -p "$root/prefix"
    log "$label: leptonica $LEPT_VERSION, tesseract $TESS_VERSION"
    cmake_build "$LEPT_SRC" "$root/lept" "$root/prefix" "" \
        -DSW_BUILD=OFF -DBUILD_PROG=OFF \
        -DENABLE_ZLIB=OFF -DENABLE_PNG=OFF -DENABLE_GIF=OFF -DENABLE_JPEG=OFF -DENABLE_TIFF=OFF -DENABLE_WEBP=OFF -DENABLE_OPENJPEG=OFF
    cmake --install "$root/lept" >/dev/null
    # LEPT_TIFF_RESULT: answer of a try_run() that cannot run when cross compiling (1 = no TIFF in leptonica)
    cmake_build "$TESS_SRC" "$root/tess" "$root/prefix" libtesseract \
        -DSW_BUILD=OFF -DBUILD_TRAINING_TOOLS=OFF -DBUILD_TESTS=OFF -DINSTALL_CONFIGS=OFF \
        -DDISABLE_TIFF=ON -DDISABLE_ARCHIVE=ON -DDISABLE_CURL=ON -DLEPT_TIFF_RESULT=1 \
        -DGRAPHICS_DISABLED=ON -DFAST_FLOAT=ON -DDISABLED_LEGACY_ENGINE=ON -DOPENMP_BUILD=OFF \
        -DLeptonica_DIR="$root/prefix/lib/cmake/leptonica"
    cp "$root/tess/libtesseract.a" "$root/prefix/lib/libtesseract.a"
    if [[ ! -d "$OUT/include" ]]; then
        mkdir -p "$OUT/include/tesseract"
        cp -R "$root/prefix/include/leptonica" "$OUT/include/"
        cp "$TESS_SRC"/include/tesseract/*.h "$root/tess/include/tesseract/version.h" "$OUT/include/tesseract/"
    fi
}

# fat_libs <label> <slice label>...: lipo the slices into lib{tesseract,leptonica}-<label>.a
fat_libs() {
    local label="$1" lib
    shift
    for lib in tesseract leptonica; do
        local inputs=() slice
        for slice in "$@"; do inputs+=("$WORK/$slice/prefix/lib/lib$lib.a"); done
        lipo -create "${inputs[@]}" -output "$OUT/lib/lib$lib-$label.a"
        strip -S "$OUT/lib/lib$lib-$label.a" 2>/dev/null
    done
}

rm -rf "$OUT"
mkdir -p "$OUT/lib"
build_slice ios-arm64 ios arm64
build_slice sim-arm64 sim arm64
build_slice sim-x86_64 sim x86_64
fat_libs ios ios-arm64
fat_libs sim sim-arm64 sim-x86_64
if [[ "$CATALYST" == on ]]; then
    build_slice catalyst-arm64 catalyst arm64
    build_slice catalyst-x86_64 catalyst x86_64
    fat_libs catalyst catalyst-arm64 catalyst-x86_64
fi
printf 'tesseract=%s\nleptonica=%s\nlto=%s\nlegacy_engine=off\nopenmp=off\n' "$TESS_VERSION" "$LEPT_VERSION" "$LTO" >"$OUT/VERSION"
log "done: $OUT"
