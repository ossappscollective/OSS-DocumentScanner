#!/usr/bin/env bash
# Benchmark PP-OCR (MNN) on an Android device with the demo app (demo-android/README.md).
#
#   scripts/android-bench.sh [-s serial] install [debug|release]       build and install the app (release = optimized, use it for timings)
#   scripts/android-bench.sh [-s serial] push-set NAME [det rec dict]  push models/cache files as <files>/models/NAME; NAME is a preset
#                                                                      (v6-tiny, v6-small, v6-medium, v5-latin) or comes with 3 file paths
#   scripts/android-bench.sh [-s serial] run --set NAME --images DIR [--runs 4] [--threads 0|1..8 | --cores 6,7] [--fp16] [--no-fix-rotation]
#                       [--max-side 1920 | --max-sides 960,1920,2560] [--out DIR]
#                                                                      push the jpg/png of DIR, run the benchmark, pull the jsonl (one per max side,
#                                                                      <set>-<maxSide>-<timestamp>.jsonl) into DIR (default build/android-bench)
#   scripts/android-bench.sh [-s serial] push-tessdata QUALITY LANG... push models/cache/tessdata/QUALITY/LANG.traineddata (scripts/fetch-tessdata.sh), QUALITY: best, standard or fast
#   scripts/android-bench.sh [-s serial] run --engine tesseract --set QUALITY --lang eng[+fra] --images DIR [--runs 4] [--out DIR]
#                                                                      the same with Tesseract called as the app does (tessdata pushed before): tesseract-QUALITY-LANG-<timestamp>.jsonl
#
# Needs adb (and ANDROID_HOME for `install`). The jsonl has the format of the host command line, see demo-android/README.md.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
PACKAGE=com.akylas.mnnocrdemo
FILES="/sdcard/Android/data/$PACKAGE/files"
CACHE="$ROOT/models/cache"

ADB=(adb)
if [[ "${1:-}" == "-s" ]]; then
    ADB=(adb -s "$2")
    shift 2
fi
COMMAND="${1:-}"
[[ $# -gt 0 ]] && shift

die() { echo "$*" >&2; exit 1; }

# files pushed by a rooted adbd (emulator default) belong to root and the app cannot read them
require_unrooted() {
    [[ "$("${ADB[@]}" shell id -u | tr -d '\r')" != 0 ]] || die "adbd runs as root, the app could not read the pushed files: adb unroot"
}

case "$COMMAND" in
    install)
        VARIANT="${1:-release}"
        [[ "$VARIANT" == debug || "$VARIANT" == release ]] || die "usage: $0 install [debug|release]"
        TASK=assembleDebug
        [[ "$VARIANT" == release ]] && TASK=assembleRelease
        (cd "$ROOT/demo-android" && ./gradlew "$TASK" --console=plain)
        "${ADB[@]}" install -r "$ROOT/demo-android/app/build/outputs/apk/$VARIANT/app-$VARIANT.apk"
        ;;
    push-set)
        NAME="${1:-}"
        [[ -n "$NAME" ]] || die "usage: $0 push-set NAME [det rec dict]"
        if [[ $# -ge 4 ]]; then
            DET="$2"; REC="$3"; DICT="$4"
        else
            case "$NAME" in
                v6-tiny) DET=PP-OCRv6_det_tiny.mnn; REC=PP-OCRv6_rec_tiny.mnn; DICT=ppocrv6_tiny_dict.txt ;;
                v6-small) DET=PP-OCRv6_det_small.mnn; REC=PP-OCRv6_rec_small.mnn; DICT=ppocrv6_dict.txt ;;
                v6-medium) DET=PP-OCRv6_det_medium.mnn; REC=PP-OCRv6_rec_medium.mnn; DICT=ppocrv6_dict.txt ;;
                v5-latin) DET=ch_PP-OCRv5_det_mobile.mnn; REC=latin_PP-OCRv5_rec_mobile.mnn; DICT=ppocrv5_latin_dict.txt ;;
                *) die "unknown preset $NAME, pass det rec dict paths" ;;
            esac
            DET="$CACHE/$DET"; REC="$CACHE/$REC"; DICT="$CACHE/$DICT"
        fi
        require_unrooted
        for FILE in "$DET" "$REC" "$DICT"; do [[ -f "$FILE" ]] || die "missing $FILE (scripts/fetch-models.sh)"; done
        "${ADB[@]}" shell mkdir -p "$FILES/models/$NAME"
        "${ADB[@]}" push "$DET" "$FILES/models/$NAME/det.mnn"
        "${ADB[@]}" push "$REC" "$FILES/models/$NAME/rec.mnn"
        "${ADB[@]}" push "$DICT" "$FILES/models/$NAME/dict.txt"
        ;;
    push-tessdata)
        QUALITY="${1:-}"
        [[ $# -ge 2 ]] || die "usage: $0 push-tessdata best|standard|fast LANG..."
        shift
        require_unrooted
        for LANGUAGE in "$@"; do
            FILE="$ROOT/models/cache/tessdata/$QUALITY/$LANGUAGE.traineddata"
            [[ -f "$FILE" ]] || die "missing $FILE (scripts/fetch-tessdata.sh $QUALITY $LANGUAGE)"
            "${ADB[@]}" shell mkdir -p "$FILES/tessdata/$QUALITY"
            "${ADB[@]}" push "$FILE" "$FILES/tessdata/$QUALITY/$LANGUAGE.traineddata"
        done
        ;;
    run)
        ENGINE=mnn; LANG_NAMES=eng
        SET=""; IMAGES=""; RUNS=4; THREADS=""; CORES=""; FP16=""; MAX_SIDE=""; MAX_SIDES=""; NO_FIX_ROTATION=""; OUT="$ROOT/build/android-bench"
        while [[ $# -gt 0 ]]; do
            case "$1" in
                --engine) ENGINE="$2"; shift 2 ;;
                --lang) LANG_NAMES="$2"; shift 2 ;;
                --set) SET="$2"; shift 2 ;;
                --images) IMAGES="$2"; shift 2 ;;
                --runs) RUNS="$2"; shift 2 ;;
                --threads) THREADS="$2"; shift 2 ;;
                --cores) CORES="$2"; shift 2 ;;
                --fp16) FP16=1; shift ;;
                --max-side) MAX_SIDE="$2"; shift 2 ;;
                --max-sides) MAX_SIDES="$2"; shift 2 ;;
                --no-fix-rotation) NO_FIX_ROTATION=1; shift ;;
                --out) OUT="$2"; shift 2 ;;
                *) die "unknown argument $1" ;;
            esac
        done
        [[ "$ENGINE" == mnn || "$ENGINE" == tesseract ]] || die "--engine is mnn or tesseract"
        [[ -n "$SET" && -d "$IMAGES" ]] || die "usage: $0 run [--engine mnn|tesseract] --set NAME --images DIR [options]"
        require_unrooted

        "${ADB[@]}" shell "rm -rf '$FILES/bench' && mkdir -p '$FILES/bench' && rm -f '$FILES/bench-results/status.txt'"
        COUNT=0
        while IFS= read -r -d '' IMAGE; do
            "${ADB[@]}" push "$IMAGE" "$FILES/bench/" > /dev/null
            COUNT=$((COUNT + 1))
        done < <(find "$IMAGES" -maxdepth 1 -type f \( -iname '*.jpg' -o -iname '*.jpeg' -o -iname '*.png' \) -print0)
        [[ $COUNT -gt 0 ]] || die "no jpg/png in $IMAGES"
        echo "pushed $COUNT images"

        EXTRAS=(--es set "$SET" --ei runs "$RUNS" --es engine "$ENGINE")
        [[ "$ENGINE" == tesseract ]] && EXTRAS+=(--es lang "$LANG_NAMES")
        [[ -n "$THREADS" ]] && EXTRAS+=(--ei threads "$THREADS")
        [[ -n "$CORES" ]] && EXTRAS+=(--es cores "$CORES")
        [[ -n "$MAX_SIDE" ]] && EXTRAS+=(--ei maxSide "$MAX_SIDE")
        [[ -n "$MAX_SIDES" ]] && EXTRAS+=(--es maxSides "$MAX_SIDES")
        [[ -n "$NO_FIX_ROTATION" ]] && EXTRAS+=(--ez fixRotation false)
        [[ -n "$FP16" ]] && EXTRAS+=(--ez fp16 true)
        "${ADB[@]}" shell am start -n "$PACKAGE/.MainActivity" --ez bench true "${EXTRAS[@]}" > /dev/null

        STATUS=""
        for ((TRY = 0; TRY < 3600; TRY++)); do
            sleep 1
            STATUS="$("${ADB[@]}" shell "cat '$FILES/bench-results/status.txt' 2>/dev/null" | tr -d '\r' || true)"
            case "$STATUS" in
                done*|error*) break ;;
            esac
            # the app died (the dir bench-results has to be created by the app, not by adb)
            [[ $TRY -gt 15 && -z "$("${ADB[@]}" shell pidof "$PACKAGE" | tr -d '\r' || true)" ]] && die "app is not running anymore, see: adb logcat -s MnnOcr AndroidRuntime"
        done
        [[ "$STATUS" == done* ]] || die "bench failed: ${STATUS:-timeout}"
        mkdir -p "$OUT"
        for RESULT in ${STATUS#done }; do
            "${ADB[@]}" pull "$FILES/bench-results/$RESULT" "$OUT/$RESULT" > /dev/null
            echo "$OUT/$RESULT"
        done
        ;;
    *)
        sed -n '2,/^# Needs adb/p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//' >&2
        exit 1
        ;;
esac
