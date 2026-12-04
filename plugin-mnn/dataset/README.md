# OCR test set and scorer

Local benchmark for the PP-OCR / MNN pipeline (quality and speed). The photos are **never committed**: `dataset.py` downloads them into `dataset/cache/` (git-ignored). Python 3, standard library only: run it as `python3 -I dataset.py ...`.

```sh
cd plugin-mnn/dataset
python3 -I dataset.py selftest                     # Levenshtein, normalisation, IoU, matching, scoring
python3 -I dataset.py list
python3 -I dataset.py fetch xfund [--limit 14] [--lang fr]
python3 -I dataset.py fetch smartdoc-qa --limit 30
python3 -I dataset.py fetch mdpbench --limit 48    # first call also downloads the 73 MB annotation file
python3 -I dataset.py fetch arabic-books
python3 -I dataset.py fetch thai-eval

# run the host CLI over a dataset, save cache/<id>/results/<name>.jsonl, then score it
M=../models/cache
python3 -I dataset.py run xfund --det $M/PP-OCRv6_det_tiny.mnn --rec $M/PP-OCRv6_rec_tiny.mnn \
    --dict $M/ppocrv6_tiny_dict.txt [--max-side 1920] [--runs 3] [--lang es,fr] [--limit N] [--name tiny] [--json out.json]

# Tesseract baseline (brew tesseract; the traineddata come from the 4.0.0 tag like the app, into cache/tessdata/<quality>)
python3 -I dataset.py tesseract xfund [--quality best|standard|fast] [--psm 3] [--lang es,fr] [--limit N]

# score results produced elsewhere (Android / iOS demo apps)
python3 -I dataset.py score xfund results.jsonl [--lang es,fr] [--json out.json]
```

`fetch` is incremental (samples already present are kept, a new `--lang`/`--limit` adds to them) and deterministic: samples are drawn round-robin over language/condition groups with a fixed seed, so every condition shows up even with a small `--limit`.

## Results format (input of `score`)

JSON lines, one object per image, same as `ppocr_cli` prints (lines not starting with `{` are ignored):
`{"file","imageWidth","imageHeight","detMs","recMs","detectedBoxes","lines":[{"text","confidence","box":{x,y,width,height},"quad":[[x,y]x4]}]}`.
The join key is the **basename** of `file` (`fr_val_3.jpg`). `quad` is not used; boxes are in the coordinates of the image the engine saw (GT boxes are rescaled when `imageWidth/Height` differ from the dataset image). `lines` order is the reading order used for page CER.
Feed the apps the images of `cache/<id>/*.jpg|png` (`index.json` lists them).

## Unified layout

`cache/<id>/<sample>.jpg|png`, `<sample>.json`, `index.json` (`{"id","source","samples":[{"sample","image","lang","script","tags"}]}`).
The Tesseract time is the wall time of the `tesseract` process (start and traineddata load included) and goes in `recMs`; its boxes are line boxes from the TSV output. `run` takes `--no-fix-rotation` to switch the page rotation fix of the pipeline off.

Sample json: `{"lang","script" (ISO 15924),"tags":{...},"size":[w,h],"origin","text"?,"lines"?:[{"text","box":[x,y,w,h]}]}`. `text` = full page text, `lines` = line boxes with text, each present only if the source has it. Tags hold only what the source provides (conditions parsed from file names or metadata).

## Metrics (`score`)

Table per group: `all`, `lang=`, `script=`, and every tag (`lighting=`, `blur=`, `rotation=`, `perspective=`, ...). `n` = images. Timings are medians / p90 over images of the `detMs` / `recMs` fields (the CLI reports the median over its `--runs`).

- **det P / R**: GT line boxes vs OCR line boxes, axis-aligned IoU >= 0.5, greedy one-to-one by decreasing IoU. Only for samples with GT `lines` (XFUND). Micro-averaged over the group. GT lines are annotation segments, so an OCR line that merges two neighbouring fields (label + value) misses; XFUND segments spanning several lines are split with their word boxes.
- **line CER**: Levenshtein on matched pairs only, NFKC, case-sensitive, whitespace collapsed, sum of edits / sum of GT chars. Unmatched GT lines do not count here (recall covers them), so it is optimistic when recall is low.
- **page CER**: only for samples that have page `text` but no `lines`. Levenshtein(GT text, OCR lines joined with `\n` in the order given) / GT chars; can exceed 100%. Limits: it penalises **reading order** (multi-column pages, newspapers, magazines, forms read row-wise), GT text that omits content the OCR legitimately reads (tables, equations, figure text, slides: MDPBench keeps only text blocks), and markup inside GT blocks (markdown/LaTeX). It is a relative metric to compare models on the same pipeline, not an absolute accuracy. Compare `doctype=textbook|book` (single column) in MDPBench for a cleaner reading.
- **char R / P** (page text samples): order-independent bag of characters, spaces removed. R = share of GT characters found anywhere in the OCR text, P = share of OCR characters present in the GT. Use R to compare engines when reading order differs (multi-column pages); P is lowered by text the GT leaves out (tables, equations).
- Arabic diacritics (U+064B-065F, 0670) are removed on both sides: no PP-OCR dictionary has them. Arabic/Hebrew visual vs logical order of the recognizer output is NOT corrected.
- Edit distance is exact and bit-parallel (Myers/Hyyro on Python ints): a 3000-char page takes about 3 ms (checked against a plain DP in `selftest`).

## Catalog

| id | source | size | languages / scripts | capture | ground truth | licence (verified where) |
|---|---|---|---|---|---|---|
| `smartdoc-qa` | [Zenodo 5293201](https://zenodo.org/records/5293201), [site](https://smartdoc.univ-lr.fr/smartdoc-qa) | one 13.66 GB zip; fetched per file | en (Latn) | 2 phones (Samsung S4, Nokia Lumia 920), 30 pages (contemporary docs, old admin letters, receipts), 5 lights (L1 day ... L5 grid shadow), motion / out-of-focus blur, 5 camera tilts of up to 10 degrees; 4,260 images | page text (`Ground_truth/page_N.txt`, manually keyed) | Zenodo metadata (API) says CC BY 4.0, but the `SmartDoc-QA_Dataset_License.pdf` inside the zip says "research purposes only, no re-distribution, cite the CBDAR 2015 paper". Treat as research-only |
| `xfund` | [github.com/doc-analysis/XFUND](https://github.com/doc-analysis/XFUND) release v1.0 | val zips 29-83 MB, 50 forms per language | zh, ja (Hans, Jpan); es, fr, it, de, pt (Latn) | filled forms, 2480x3508 pages (A4 at 300 dpi; "scan" is my reading of the size, the README only says human-labeled forms); no lighting/blur/rotation variation | line segments with box + text, word boxes | CC BY-NC-SA 4.0 (repo README, section License) |
| `mdpbench` | [HF Delores-Lin/MDPBench](https://huggingface.co/datasets/Delores-Lin/MDPBench), [paper 2603.28130](https://arxiv.org/abs/2603.28130), code in `Yuliang-Liu/MultimodalOCR/MDPBench` | public split 2,720 images (680 private are not downloadable); one 73 MB json + one file per image | ar, de, en, es, fr, hi, id, it, ja, ko, nl, pt, ru, th, vi, zh, zh-Hant (all scripts incl. Arab, Hang, Cyrl, Thai, Deva). Photos are very uneven per language: ko has 4 photos / 156 digital, vi 0 photos | digital pages, each with ~3 photographed versions in the file listing (paper: printed or on-screen pages; iPhone EXIF seen) in indoor/outdoor light, underexposure, flash, shadow, blur, page wrinkle/crease/bend, oblique/left/right shots | page text from layout blocks (OmniDocBench format). Block polygons are those of the digital page and are identical for the photos of it, so no box metric is built | HF dataset card and API: Apache-2.0. GitHub repo: MIT. Page content (newspapers, books, papers) is third-party, rights not checked |
| `arabic-books` | [HF freococo/ocr_arabic_books](https://huggingface.co/datasets/freococo/ocr_arabic_books) via the datasets-server API | 368 files, parquet; fetched by row | ar (Arab) | clean scans of printed book pages (viewed one: ~1000x1250, harakat on) | `body` + `footnotes` (+ `page_header`) text | CC BY-NC-ND 4.0 (dataset card). Underlying book rights unverified |
| `thai-eval` | [HF openthaigpt/thai-ocr-evaluation](https://huggingface.co/datasets/openthaigpt/thai-ocr-evaluation) | 104 png | th (Thai) + some en | small crops (one line or word, typically 200-600 px wide), categories `document`, `document_enth`, `real_document`, `scene_text`, `handwritten`; tag `category` | text per crop | CC BY-SA 4.0 (dataset card); card says images derive from "open-source websites", not further verified |

Checked and left out: `narawit16/thai-govern-test-ocr` (CC BY 4.0 / ODC-BY, but rendered digital PDF pages, no photos); `hyeongyeolryu/korean_outdoor_ocr` (Korean signage, AI-Hub origin, no licence stated); several Arabic/Hindi/Korean HF sets that are synthetic renders or have no licence tag. Korean, Cyrillic and Devanagari real photos with a verified licence: **MDPBench is the only one found** (ko photos: 4 only).

## Notes on specific sources

- **SmartDoc-QA fetch**: `RangeZip` reads the zip64 end record and the 6 MB central directory (29,900 entries) with HTTP Range, then each image with one more Range request (Zenodo answers `206`). Zenodo sends `X-RateLimit-Limit: 133`; requests are retried on 429 with `Retry-After`. 3 MB per image. `D<n>` selects `Ground_truth/page_<n>.txt`. Tags: `lighting` (L1 day, L2 day+neon, L3 night+lamp, L4 lamp+shadow, L5 lamp+grid shadow), `blur` (none, motion-horizontal, motion-2d, defocus), `perspective` (a/b tilt in degrees, `parallel` for 0/0), `distortion` single/multiple, `device`. **All 5 images I viewed (both phones, pages and receipts) show the page rotated 90 degrees counter-clockwise** (landscape shot of a portrait page, EXIF orientation says upright). That is not in the source metadata, so it is not a tag. The pipeline fixes it (`fixRotation`, on by default); with `--no-fix-rotation` the page CER is about 98%.
- **MDPBench tags** are parsed from the file names: `capture` (digital/photo), `lighting` (`indoor_light`, `outdoor_light`, `outdoor_underexposure`, ...), `blur`, `rotation` (`top`, `left`, `right`, `oblique`: the shot direction token; the paper says left, right, inverted and oblique; I saw that `left` is a page turned about 30 degrees and could not confirm `down` = upside down), `shadow`, `flash`, `deform` (crease, wrinkle, bend-in/out, hold), `doctype`. Page text = blocks of types text, title, header, footer, captions, footnotes, page number, sorted by `order`; tables, equations and figures are left out.
- **arabic-books / thai-eval** come through `datasets-server.huggingface.co/rows` (JSON, signed image URLs), so no parquet reader is needed.

## Models and scripts

The v6 dictionaries (`ppocrv6_tiny_dict.txt`, `ppocrv6_dict.txt`) hold CJK, Latin and Greek only (checked: no Hangul, Cyrillic, Arabic, Thai, Devanagari), and the v5 `latin` model only Latin: for ko/ru/ar/th/hi the matching v5 per-script recognizers listed in `../models/manifest.json` (`korean`, `cyrillic`, `arabic`, `th`, `devanagari`) are needed; they are not in `models/cache` yet. Use `--lang` to score only the languages a model fits.
