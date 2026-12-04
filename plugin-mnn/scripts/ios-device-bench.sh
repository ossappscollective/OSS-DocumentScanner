#!/usr/bin/env bash
# Run the demo-ios benchmark on a physical iPhone (devicectl) and bring the results jsonl back.
# The phone must be unlocked, trusted, in Developer Mode and reachable (USB or network): `xcrun devicectl list devices` says "connected".
#
#   scripts/ios-device-bench.sh --team <team id> --build            # build Release, install, then exit
#   scripts/ios-device-bench.sh --engine mnn --preset v6_tiny --images DIR [--runs 5] [--max-side 1920 | --max-sides 960,1920] [--threads 0] [--fp16] [--no-fix-rotation]
#   scripts/ios-device-bench.sh --engine mnn --set mine --det det.mnn --rec rec.mnn --dict dict.txt --images DIR
#   scripts/ios-device-bench.sh --engine vision --images DIR [--languages "fr-FR,en-US"] [--auto-detect YES|NO]   (the app default is YES)
#   scripts/ios-device-bench.sh --info                              # iOS version, Vision revision and supported languages
#
# --threads 0 (default) is the automatic choice (performance cores, see mnn::performanceCoreIds), N sets N threads.
# --threads-sweep 1,2,3,4,6,0 compares thread counts in one run, the runs alternate between them on every image (one jsonl per value,
# <engine>-<set>-<maxSide>-t<threads>-<timestamp>.jsonl): the phone heats up and slows down, so separate runs are not comparable.
# Other options: --device <udid|name, default $IOS_DEVICE or the only connected physical iPhone>  --out <dir, default build/ios-device-bench>
#                --timeout <seconds, default 1800>  --team <team id for --build>
# The output dir gets the jsonl files and <engine>-<set>.log (what the app printed on stderr).
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
BUNDLE_ID=com.akylas.mnnocrdemo
CACHE="$ROOT/models/cache"
APP="$ROOT/demo-ios/build/DerivedData-device/Build/Products/Release-iphoneos/MNNOCRDemo.app"

ENGINE=""; SET=""; DET=""; REC=""; DICT=""; IMAGES=""; RUNS=5; MAX_SIDE=1920; MAX_SIDES=""; FIX_ROTATION=YES; THREADS=0; FP16=NO
THREADS_SWEEP=""; LANGUAGES=""; AUTO_DETECT=""; DEVICE="${IOS_DEVICE:-}"; OUT="$ROOT/build/ios-device-bench"; TIMEOUT=1800; TEAM=""; BUILD=NO; INFO=NO
while [[ $# -gt 0 ]]; do
    case "$1" in
        --engine) ENGINE="$2"; shift 2 ;;
        --preset)
            SET="$2"; shift 2
            case "$SET" in
                v6_tiny) DET="$CACHE/PP-OCRv6_det_tiny.mnn"; REC="$CACHE/PP-OCRv6_rec_tiny.mnn"; DICT="$CACHE/ppocrv6_tiny_dict.txt" ;;
                v6_small) DET="$CACHE/PP-OCRv6_det_small.mnn"; REC="$CACHE/PP-OCRv6_rec_small.mnn"; DICT="$CACHE/ppocrv6_dict.txt" ;;
                v5_latin) DET="$CACHE/ch_PP-OCRv5_det_mobile.mnn"; REC="$CACHE/latin_PP-OCRv5_rec_mobile.mnn"; DICT="$CACHE/ppocrv5_latin_dict.txt" ;;
                v5_*) # v5_<script>: arabic, cyrillic, devanagari, korean, th, ta, te, el, en, eslav, latin
                    SCRIPT="${SET#v5_}"
                    DET="$CACHE/ch_PP-OCRv5_det_mobile.mnn"; REC="$CACHE/${SCRIPT}_PP-OCRv5_rec_mobile.mnn"; DICT="$CACHE/ppocrv5_${SCRIPT}_dict.txt" ;;
                *) echo "unknown preset $SET (v6_tiny, v6_small, v5_<script>)" >&2; exit 1 ;;
            esac ;;
        --set) SET="$2"; shift 2 ;;
        --det) DET="$2"; shift 2 ;;
        --rec) REC="$2"; shift 2 ;;
        --dict) DICT="$2"; shift 2 ;;
        --images) IMAGES="$2"; shift 2 ;;
        --runs) RUNS="$2"; shift 2 ;;
        --max-side) MAX_SIDE="$2"; shift 2 ;;
        --max-sides) MAX_SIDES="$2"; shift 2 ;;
        --no-fix-rotation) FIX_ROTATION=NO; shift ;;
        --threads) THREADS="$2"; shift 2 ;;
        --threads-sweep) THREADS_SWEEP="$2"; shift 2 ;;
        --fp16) FP16=YES; shift ;;
        --languages) LANGUAGES="$2"; shift 2 ;;
        --auto-detect) AUTO_DETECT="$2"; shift 2 ;;
        --device) DEVICE="$2"; shift 2 ;;
        --out) OUT="$2"; shift 2 ;;
        --timeout) TIMEOUT="$2"; shift 2 ;;
        --team) TEAM="$2"; shift 2 ;;
        --build) BUILD=YES; shift ;;
        --info) INFO=YES; shift ;;
        *) echo "unknown argument $1" >&2; exit 1 ;;
    esac
done

if [[ -z "$DEVICE" ]]; then
    # a paired phone shows "available (paired)" until a command connects to it
    DEVICE="$(xcrun devicectl list devices 2>/dev/null | grep physical | grep -oE '[0-9A-F]{8}-[0-9A-F]{16}' | head -1 || true)"
    [[ -n "$DEVICE" ]] || { echo "no physical device (xcrun devicectl list devices): unlock the phone, trust this Mac, enable Developer Mode, or pass --device" >&2; exit 1; }
fi

if [[ "$BUILD" == YES ]]; then
    [[ -n "$TEAM" ]] || { echo "--build needs --team <DEVELOPMENT_TEAM id>" >&2; exit 1; }
    (cd "$ROOT/demo-ios" && xcodegen generate >/dev/null \
        && xcodebuild -project MNNOCRDemo.xcodeproj -scheme MNNOCRDemo -sdk iphoneos -configuration Release \
            -destination "id=$DEVICE" -derivedDataPath build/DerivedData-device DEVELOPMENT_TEAM="$TEAM" -allowProvisioningUpdates build 2>&1 | grep -E "error:|BUILD")
    # the first install after a build sometimes fails with IXRemoteErrorDomain 6, a second try works
    xcrun devicectl device install app --device "$DEVICE" "$APP" >/dev/null 2>&1 || xcrun devicectl device install app --device "$DEVICE" "$APP" >/dev/null
    echo "installed $APP"
    exit 0
fi

launch() { # arguments of the app, console output on stdout
    xcrun devicectl device process launch --device "$DEVICE" --terminate-existing --console --timeout "$TIMEOUT" "$BUNDLE_ID" -- "$@" -exitWhenDone YES
}
copy_to() { # <source> <destination in the container>
    xcrun devicectl device copy to --device "$DEVICE" --source "$1" --destination "$2" --domain-type appDataContainer --domain-identifier "$BUNDLE_ID" --remove-existing-content true >/dev/null
}

if [[ "$INFO" == YES ]]; then
    launch -engine vision
    exit 0
fi

[[ "$ENGINE" == mnn || "$ENGINE" == vision ]] || { echo "--engine mnn|vision (or --info, --build) is required" >&2; exit 1; }
[[ -d "$IMAGES" ]] || { echo "--images DIR is required" >&2; exit 1; }
if [[ "$ENGINE" == mnn ]]; then
    [[ -n "$SET" && -f "$DET" && -f "$REC" && -f "$DICT" ]] || { echo "mnn needs --preset, or --set with --det --rec --dict (run scripts/fetch-models.sh first)" >&2; exit 1; }
fi

mkdir -p "$OUT"
STAGE="$(mktemp -d)"
trap 'rm -rf "$STAGE"' EXIT
# One copy of the whole Documents tree: --remove-existing-content empties all of Documents, not only the destination
TREE="$STAGE/Documents"
mkdir -p "$TREE/bench" "$TREE/bench-results"
: > "$TREE/bench-results/keep.txt"
find "$IMAGES" -maxdepth 1 -type f \( -iname '*.jpg' -o -iname '*.jpeg' -o -iname '*.png' \) -exec cp {} "$TREE/bench/" \;
if [[ "$ENGINE" == mnn ]]; then
    mkdir -p "$TREE/models/$SET"
    cp "$DET" "$TREE/models/$SET/det.mnn"
    cp "$REC" "$TREE/models/$SET/rec.mnn"
    cp "$DICT" "$TREE/models/$SET/dict.txt"
fi
copy_to "$TREE" Documents

ARGS=(-engine "$ENGINE" -bench YES -benchRuns "$RUNS" -maxSide "$MAX_SIDE" -fixRotation "$FIX_ROTATION" -threads "$THREADS" -fp16 "$FP16")
if [[ "$ENGINE" == mnn ]]; then
    ARGS+=(-set "$SET")
    [[ -n "$MAX_SIDES" ]] && ARGS+=(-maxSides "$MAX_SIDES")
    [[ -n "$THREADS_SWEEP" ]] && ARGS+=(-benchThreads "$THREADS_SWEEP")
fi
[[ -n "$LANGUAGES" ]] && ARGS+=(-languages "$LANGUAGES")
[[ -n "$AUTO_DETECT" ]] && ARGS+=(-autoDetect "$AUTO_DETECT")

LOG="$OUT/$ENGINE-${SET:-vision}.log"
launch "${ARGS[@]}" 2>&1 | tee "$LOG" | grep -vE '^\{' || true
grep -q '^bench done' "$LOG" || { echo "the benchmark did not finish (see $LOG)" >&2; exit 1; }

xcrun devicectl device copy from --device "$DEVICE" --source Documents/bench-results --destination "$OUT" --domain-type appDataContainer --domain-identifier "$BUNDLE_ID" >/dev/null
echo "results in $OUT:"
ls "$OUT"
