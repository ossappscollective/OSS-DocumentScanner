#!/usr/bin/env bash
# Builds platforms/android/plugin_opencv.aar: libnsopencv.so + libomp.so per ABI, and the headers as a prefab package.
#
#   scripts/build-android-aar.sh [-PdisableSVE]
#
# Needs the Android SDK (ANDROID_HOME, default ~/Library/Android/sdk) with NDK 27.3.13750724 and CMake 3.22.1, JDK 17,
# and an llvm-objcopy 20+ (brew install llvm), see src-native/android/opencv/src/main/cpp/CMakeLists.txt.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
export ANDROID_HOME="${ANDROID_HOME:-$HOME/Library/Android/sdk}"
[[ -d "$ANDROID_HOME" ]] || { echo "Android SDK not found, set ANDROID_HOME" >&2; exit 1; }
[[ -d "$ANDROID_HOME/ndk/27.3.13750724" ]] || { echo "NDK 27.3.13750724 missing in $ANDROID_HOME/ndk" >&2; exit 1; }
for ABI in arm64-v8a armeabi-v7a x86_64; do
    [[ -f "$ROOT/exports/$ABI.txt" ]] || { echo "exports/$ABI.txt missing: scripts/gen-opencv-exports.sh $ABI" >&2; exit 1; }
done

cd "$ROOT/src-native/android"
./gradlew --no-daemon :opencv:assembleRelease "$@"

mkdir -p "$ROOT/platforms/android"
cp "$ROOT/src-native/android/opencv/build/outputs/aar/opencv-release.aar" "$ROOT/platforms/android/plugin_opencv.aar"
echo "done    $ROOT/platforms/android/plugin_opencv.aar"
