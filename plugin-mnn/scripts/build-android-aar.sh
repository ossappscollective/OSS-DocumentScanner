#!/usr/bin/env bash
# Builds platforms/android/plugin_mnn.aar: Kotlin + JNI (cpp/src PP-OCR pipeline) + libMNN.so, arm64-v8a and armeabi-v7a.
# OpenCV comes from plugin-opencv (plugin_opencv.aar must be built first), it is not packaged here.
#
#   scripts/build-android-aar.sh
#
# Needs the Android SDK (ANDROID_HOME, default ~/Library/Android/sdk) with NDK 27.3.13750724, and JDK 17.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
MNN_TAG=3.6.2
MNN_COMMIT=7e3c6fb5225d3ccf22807ee641332669df34650d
SOURCE="$ROOT/build/MNN-src"

export ANDROID_HOME="${ANDROID_HOME:-$HOME/Library/Android/sdk}"
[[ -d "$ANDROID_HOME" ]] || { echo "Android SDK not found, set ANDROID_HOME" >&2; exit 1; }
[[ -d "$ANDROID_HOME/ndk/27.3.13750724" ]] || { echo "NDK 27.3.13750724 missing in $ANDROID_HOME/ndk" >&2; exit 1; }

[[ -f "$ROOT/../plugin-opencv/platforms/android/plugin_opencv.aar" ]] || { echo "plugin-opencv/platforms/android/plugin_opencv.aar missing: plugin-opencv/scripts/build-android-aar.sh" >&2; exit 1; }

# libMNN.so per ABI
"$ROOT/scripts/fetch-mnn.sh" android

# the Android release has no headers: they come from the sources at the same tag
if [[ ! -d "$SOURCE/.git" ]]; then
    git clone --depth 1 --branch "$MNN_TAG" https://github.com/alibaba/MNN "$SOURCE"
fi
ACTUAL="$(git -C "$SOURCE" rev-parse HEAD)"
[[ "$ACTUAL" == "$MNN_COMMIT" ]] || { echo "MNN-src is at $ACTUAL, expected $MNN_COMMIT ($MNN_TAG)" >&2; exit 1; }

cd "$ROOT/src-native/android"
./gradlew --no-daemon :mnn:assembleRelease

mkdir -p "$ROOT/platforms/android"
cp "$ROOT/src-native/android/mnn/build/outputs/aar/mnn-release.aar" "$ROOT/platforms/android/plugin_mnn.aar"
echo "done    $ROOT/platforms/android/plugin_mnn.aar"
