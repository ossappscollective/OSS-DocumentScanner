#!/usr/bin/env bash
# Download tessdata the way the app does (app/services/ocr.ts): the 4.0.0 tag of tessdata_best / tessdata / tessdata_fast.
# Kept in models/cache/tessdata/<quality>/<lang>.traineddata (gitignored), existing files are kept. Not pinned: the app does not verify them either.
#
#   scripts/fetch-tessdata.sh best eng fra          quality: best | standard | fast
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
QUALITY="${1:-}"
shift || true
case "$QUALITY" in
    best) REPOSITORY=tessdata_best ;;
    standard) REPOSITORY=tessdata ;;
    fast) REPOSITORY=tessdata_fast ;;
    *) echo "usage: $0 best|standard|fast <lang>..." >&2; exit 1 ;;
esac
[[ $# -gt 0 ]] || { echo "usage: $0 best|standard|fast <lang>..." >&2; exit 1; }

DEST="$ROOT/models/cache/tessdata/$QUALITY"
mkdir -p "$DEST"
for LANGUAGE in "$@"; do
    TARGET="$DEST/$LANGUAGE.traineddata"
    if [[ -s "$TARGET" ]]; then
        echo "ok      $QUALITY/$LANGUAGE.traineddata"
        continue
    fi
    echo "get     $QUALITY/$LANGUAGE.traineddata"
    curl -fsSL --retry 3 -o "$TARGET.part" "https://github.com/tesseract-ocr/$REPOSITORY/raw/4.0.0/$LANGUAGE.traineddata"
    mv "$TARGET.part" "$TARGET"
done
