#!/usr/bin/env bash
# Run the demo-ios benchmark on a booted simulator and bring the results jsonl back.
# On a device, copy the files by hand (see demo-ios/README.md), this script only drives simctl.
#
#   scripts/ios-bench.sh --engine mnn --preset v6_tiny --images DIR [--runs 5] [--max-side 1920 | --max-sides 960,1920,2560] [--threads 4] [--fp16] [--no-fix-rotation]
#   scripts/ios-bench.sh --engine mnn --set mine --det det.mnn --rec rec.mnn --dict dict.txt --images DIR
#   --max-sides writes one jsonl per value (mnn only): <engine>-<set>-<maxSide>-<timestamp>.jsonl. Vision runs once.
#   scripts/ios-bench.sh --engine vision --images DIR [--languages "en-US,fr-FR"]
#
# Other options: --udid <simulator, default booted>  --out <dir, default build/ios-bench>  --timeout <seconds, default 900>
#                --app <.app to install first>
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
BUNDLE_ID=com.akylas.mnnocrdemo
CACHE="$ROOT/models/cache"

ENGINE=""; SET=""; DET=""; REC=""; DICT=""; IMAGES=""; RUNS=5; MAX_SIDE=1920; MAX_SIDES=""; FIX_ROTATION=YES; THREADS=4; FP16=NO
LANGUAGES=""; UDID=booted; OUT="$ROOT/build/ios-bench"; TIMEOUT=900; APP=""
while [[ $# -gt 0 ]]; do
    case "$1" in
        --engine) ENGINE="$2"; shift 2 ;;
        --preset)
            SET="$2"; shift 2
            case "$SET" in
                v6_tiny) DET="$CACHE/PP-OCRv6_det_tiny.mnn"; REC="$CACHE/PP-OCRv6_rec_tiny.mnn"; DICT="$CACHE/ppocrv6_tiny_dict.txt" ;;
                v6_small) DET="$CACHE/PP-OCRv6_det_small.mnn"; REC="$CACHE/PP-OCRv6_rec_small.mnn"; DICT="$CACHE/ppocrv6_dict.txt" ;;
                v5_latin) DET="$CACHE/ch_PP-OCRv5_det_mobile.mnn"; REC="$CACHE/latin_PP-OCRv5_rec_mobile.mnn"; DICT="$CACHE/ppocrv5_latin_dict.txt" ;;
                *) echo "unknown preset $SET (v6_tiny, v6_small, v5_latin)" >&2; exit 1 ;;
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
        --fp16) FP16=YES; shift ;;
        --languages) LANGUAGES="$2"; shift 2 ;;
        --udid) UDID="$2"; shift 2 ;;
        --out) OUT="$2"; shift 2 ;;
        --timeout) TIMEOUT="$2"; shift 2 ;;
        --app) APP="$2"; shift 2 ;;
        *) echo "unknown argument $1" >&2; exit 1 ;;
    esac
done
[[ "$ENGINE" == mnn || "$ENGINE" == vision ]] || { echo "--engine mnn|vision is required" >&2; exit 1; }
[[ -d "$IMAGES" ]] || { echo "--images DIR is required" >&2; exit 1; }
if [[ "$ENGINE" == mnn ]]; then
    [[ -n "$SET" && -f "$DET" && -f "$REC" && -f "$DICT" ]] || { echo "mnn needs --preset, or --set with --det --rec --dict (run scripts/fetch-models.sh first)" >&2; exit 1; }
fi

if [[ -n "$APP" ]]; then
    xcrun simctl install "$UDID" "$APP"
fi
DATA="$(xcrun simctl get_app_container "$UDID" "$BUNDLE_ID" data)"
DOCUMENTS="$DATA/Documents"
xcrun simctl terminate "$UDID" "$BUNDLE_ID" 2>/dev/null || true

rm -rf "$DOCUMENTS/bench" "$DOCUMENTS/bench-results"
mkdir -p "$DOCUMENTS/bench" "$DOCUMENTS/bench-results"
find "$IMAGES" -maxdepth 1 -type f \( -iname '*.jpg' -o -iname '*.jpeg' -o -iname '*.png' \) -exec cp {} "$DOCUMENTS/bench/" \;
if [[ "$ENGINE" == mnn ]]; then
    mkdir -p "$DOCUMENTS/models/$SET"
    cp "$DET" "$DOCUMENTS/models/$SET/det.mnn"
    cp "$REC" "$DOCUMENTS/models/$SET/rec.mnn"
    cp "$DICT" "$DOCUMENTS/models/$SET/dict.txt"
fi

ARGS=(-engine "$ENGINE" -bench YES -benchRuns "$RUNS" -maxSide "$MAX_SIDE" -fixRotation "$FIX_ROTATION" -threads "$THREADS" -fp16 "$FP16")
EXPECTED=1
if [[ "$ENGINE" == mnn ]]; then
    ARGS+=(-set "$SET")
    if [[ -n "$MAX_SIDES" ]]; then
        ARGS+=(-maxSides "$MAX_SIDES")
        EXPECTED=$(echo "$MAX_SIDES" | tr ',' '\n' | grep -c .)
    fi
fi
[[ -n "$LANGUAGES" ]] && ARGS+=(-languages "$LANGUAGES")
xcrun simctl launch "$UDID" "$BUNDLE_ID" "${ARGS[@]}"

mkdir -p "$OUT"
DEADLINE=$((SECONDS + TIMEOUT))
while (( $(ls "$DOCUMENTS/bench-results"/*.jsonl 2>/dev/null | wc -l) < EXPECTED )); do
    (( SECONDS < DEADLINE )) || { echo "timeout: no result after ${TIMEOUT}s" >&2; exit 1; }
    sleep 1
done
cp "$DOCUMENTS/bench-results"/*.jsonl "$OUT/"
xcrun simctl terminate "$UDID" "$BUNDLE_ID" 2>/dev/null || true
echo "results in $OUT:"
ls "$OUT"
