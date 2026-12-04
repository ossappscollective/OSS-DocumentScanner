#!/usr/bin/env bash
# Builds the minimal Tesseract + Leptonica static libraries plugin-tesseract links on Android (build/tesseract/android).
#
#   scripts/build-android-tesseract.sh [--openmp on|off] [--legacy on|off] [--out DIR] [--abis "arm64-v8a armeabi-v7a x86_64"]
#
# Same upstream sources as scripts/native-libs (versions.env: tesseract 5.5.1, leptonica 1.85.0, downloaded into build/native-libs),
# but only what the OCR of the plugin uses:
#   - Tesseract without the legacy engine (DISABLED_LEGACY_ENGINE): LSTM only, which is what the tessdata `best` and `fast` models are.
#     A `tessdata` (standard) model has both engines and runs as LSTM, a legacy only model (osd, equ) cannot be loaded. --legacy on keeps the engine.
#   - Leptonica without any image codec (no png, jpeg, tiff, webp, gif, zlib): the plugin only hands in-memory pixels over.
#   - -Os, thin LTO, one section per function and hidden visibility, so that the final link of libtesseract_ocr.so can drop what is not called.
#   - No OpenMP by default: on a phone it made no difference to the speed of the LSTM. --openmp on builds Tesseract with it, libtesseract_ocr.so then links the shared libomp.so of plugin-opencv
#     (two static OpenMP runtimes in one process abort at load).
#
# Needs cmake, curl, the Android NDK (ANDROID_NDK_HOME, default ~/Library/Android/sdk/ndk/27.3.13750724).
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
# shellcheck source=../../scripts/native-libs/lib/common.sh
source "$ROOT/../scripts/native-libs/lib/common.sh"

OPENMP=off
OUT="$ROOT/build/tesseract/android"
ABIS="$(android_abis)"
LEGACY=off
while [[ $# -gt 0 ]]; do
    case "$1" in
        --openmp) OPENMP="${2:-}"; shift 2 ;;
        --out) OUT="${2:-}"; shift 2 ;;
        --abis) ABIS="${2:-}"; shift 2 ;;
        --legacy) LEGACY="${2:-}"; shift 2 ;;
        *) die "unknown option $1" ;;
    esac
done
[[ "$OPENMP" == on || "$OPENMP" == off ]] || die "--openmp on|off"
[[ "$LEGACY" == on || "$LEGACY" == off ]] || die "--legacy on|off"

ANDROID_NDK_HOME="${ANDROID_NDK_HOME:-${ANDROID_HOME:-$HOME/Library/Android/sdk}/ndk/$NATIVE_LIBS_NDK_VERSION}"
require_android_ndk
require_cmd cmake
require_cmd curl

TESS_VERSION="$TESSERACT_DEFAULT_VERSION"
LEPT_VERSION="$(pin_get TESSERACT "$TESS_VERSION" LEPTONICA)"
SRC="$NATIVE_LIBS_WORK/src"
WORK="$ROOT/build/work-openmp-$OPENMP"
fetch_source() { # fetch_source <name> <url> <version> <sha-key>
    local archive="$NATIVE_LIBS_DL/$1-$3.tar.gz" sha_var="SHA256_$4"
    download "$2" "$archive" "${!sha_var:-}"
    extract_tarball "$archive" "$SRC/$1-$3"
}
fetch_source tesseract "https://github.com/tesseract-ocr/tesseract/archive/refs/tags/$TESS_VERSION.tar.gz" "$TESS_VERSION" "tesseract_$(version_key "$TESS_VERSION")"
fetch_source leptonica "https://github.com/DanBloomberg/leptonica/archive/refs/tags/$LEPT_VERSION.tar.gz" "$LEPT_VERSION" "leptonica_$(version_key "$LEPT_VERSION")"
TESS_SRC="$SRC/tesseract-$TESS_VERSION"
LEPT_SRC="$SRC/leptonica-$LEPT_VERSION"

SIZE_FLAGS="-Os -DNDEBUG -flto=thin -ffunction-sections -fdata-sections -fvisibility=hidden"

# cmake_build <src> <build dir> <prefix> [target] [cmake args...]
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

# NDK cpu-features, found by Tesseract through find_package(CpuFeaturesNdkCompat) (same shim as scripts/native-libs/build-tesseract.sh)
make_cpufeatures_shim() { # make_cpufeatures_shim <abi> <dir>
    local abi="$1" dir="$2" cpuf="$ANDROID_NDK_HOME/sources/android/cpufeatures"
    rm -rf "$dir"
    mkdir -p "$dir/lib/cmake/CpuFeaturesNdkCompat" "$dir/include/ndk_compat" "$dir/build"
    cp "$cpuf/cpu-features.h" "$dir/include/ndk_compat/"
    cat >"$dir/build/CMakeLists.txt" <<CMAKE
cmake_minimum_required(VERSION 3.14)
project(ndk_compat C)
add_library(ndk_compat STATIC $cpuf/cpu-features.c)
target_compile_definitions(ndk_compat PRIVATE _GNU_SOURCE)
target_link_libraries(ndk_compat PUBLIC dl)
CMAKE
    cmake -S "$dir/build" -B "$dir/build/b" -DCMAKE_BUILD_TYPE=Release \
        -DCMAKE_TOOLCHAIN_FILE="$ANDROID_NDK_HOME/build/cmake/android.toolchain.cmake" -DANDROID_ABI="$abi" \
        -DANDROID_PLATFORM="android-$NATIVE_LIBS_ANDROID_API" -DCMAKE_ARCHIVE_OUTPUT_DIRECTORY="$dir/lib" \
        >"$dir/build/configure.log" 2>&1 && cmake --build "$dir/build/b" >"$dir/build/build.log" 2>&1 \
        || die "cpu-features shim failed for $abi (see $dir/build)"
    cat >"$dir/lib/cmake/CpuFeaturesNdkCompat/CpuFeaturesNdkCompatConfig.cmake" <<CMAKE
if(NOT TARGET CpuFeatures::ndk_compat)
  add_library(CpuFeatures::ndk_compat STATIC IMPORTED)
  set_target_properties(CpuFeatures::ndk_compat PROPERTIES
    IMPORTED_LOCATION "\${CMAKE_CURRENT_LIST_DIR}/../../libndk_compat.a")
endif()
CMAKE
}

rm -rf "$OUT"
mkdir -p "$OUT/staticlibs" "$WORK"
for ABI in $ABIS; do
    log "$ABI: leptonica $LEPT_VERSION, tesseract $TESS_VERSION (openmp $OPENMP)"
    TOOLCHAIN_ARGS=(
        -DCMAKE_TOOLCHAIN_FILE="$ANDROID_NDK_HOME/build/cmake/android.toolchain.cmake"
        -DANDROID_ABI="$ABI" -DANDROID_PLATFORM="android-$NATIVE_LIBS_ANDROID_API"
        -DANDROID_STL=c++_shared -DANDROID_SUPPORT_FLEXIBLE_PAGE_SIZES=ON
        -DCMAKE_FIND_ROOT_PATH_MODE_PACKAGE=BOTH -DCMAKE_FIND_ROOT_PATH_MODE_INCLUDE=BOTH -DCMAKE_FIND_ROOT_PATH_MODE_LIBRARY=BOTH)
    [[ "$ABI" == armeabi-v7a ]] && TOOLCHAIN_ARGS+=(-DANDROID_ARM_NEON=ON)
    PREFIX="$WORK/$ABI/prefix"
    rm -rf "$WORK/$ABI"
    mkdir -p "$PREFIX"
    make_cpufeatures_shim "$ABI" "$WORK/cpufeatures-$ABI"

    cmake_build "$LEPT_SRC" "$WORK/$ABI/lept" "$PREFIX" "" \
        -DSW_BUILD=OFF -DBUILD_PROG=OFF \
        -DENABLE_ZLIB=OFF -DENABLE_PNG=OFF -DENABLE_GIF=OFF -DENABLE_JPEG=OFF -DENABLE_TIFF=OFF -DENABLE_WEBP=OFF -DENABLE_OPENJPEG=OFF
    cmake --install "$WORK/$ABI/lept" >/dev/null

    # LEPT_TIFF_RESULT: answer of a try_run() that cannot run when cross compiling (1 = no TIFF in leptonica)
    cmake_build "$TESS_SRC" "$WORK/$ABI/tess" "$PREFIX" libtesseract \
        -DSW_BUILD=OFF -DBUILD_TRAINING_TOOLS=OFF -DBUILD_TESTS=OFF -DINSTALL_CONFIGS=OFF \
        -DDISABLE_TIFF=ON -DDISABLE_ARCHIVE=ON -DDISABLE_CURL=ON -DLEPT_TIFF_RESULT=1 \
        -DGRAPHICS_DISABLED=ON -DFAST_FLOAT=ON "-DDISABLED_LEGACY_ENGINE=$([[ $LEGACY == off ]] && echo ON || echo OFF)" \
        "-DOPENMP_BUILD=$([[ $OPENMP == on ]] && echo ON || echo OFF)" \
        -DCpuFeaturesNdkCompat_DIR="$WORK/cpufeatures-$ABI/lib/cmake/CpuFeaturesNdkCompat" \
        -DLeptonica_DIR="$PREFIX/lib/cmake/leptonica"

    LIB="$OUT/staticlibs/$ABI"
    mkdir -p "$LIB"
    cp "$WORK/$ABI/tess/libtesseract.a" "$PREFIX/lib/libleptonica.a" "$WORK/cpufeatures-$ABI/lib/libndk_compat.a" "$LIB/"
    if [[ ! -d "$OUT/include" ]]; then
        mkdir -p "$OUT/include/tesseract"
        cp -R "$PREFIX/include/leptonica" "$OUT/include/"
        cp "$TESS_SRC"/include/tesseract/*.h "$WORK/$ABI/tess/include/tesseract/version.h" "$OUT/include/tesseract/"
    fi
done
printf 'tesseract=%s\nleptonica=%s\nopenmp=%s\nlegacy_engine=%s\n' "$TESS_VERSION" "$LEPT_VERSION" "$OPENMP" "$LEGACY" >"$OUT/VERSION"
log "done: $OUT"
