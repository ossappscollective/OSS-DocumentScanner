#!/usr/bin/env python3
"""OCR test set builder and scorer for plugin-mnn. Standard library only. See README.md.

    python3 -I dataset.py list
    python3 -I dataset.py fetch <id> [--limit N] [--lang xx]
    python3 -I dataset.py score <id> results.jsonl [--lang xx] [--json out.json]
    python3 -I dataset.py run <id> --det det.mnn --rec rec.mnn --dict dict.txt [--max-side N]
    python3 -I dataset.py selftest
"""
import argparse
import collections
import json
import os
import random
import re
import struct
import subprocess
import sys
import time
import unicodedata
import urllib.error
import urllib.parse
import urllib.request
import zlib
from pathlib import Path

HERE = Path(__file__).resolve().parent
CACHE = HERE / "cache"
DEFAULT_CLI = HERE.parent / "build" / "host" / "ppocr_cli"
IOU_THRESHOLD = 0.5

SCRIPTS = {
    "ar": "Arab", "de": "Latn", "en": "Latn", "es": "Latn", "fr": "Latn", "hi": "Deva", "id": "Latn", "it": "Latn",
    "ja": "Jpan", "ko": "Hang", "nl": "Latn", "pt": "Latn", "ru": "Cyrl", "th": "Thai", "vi": "Latn", "zh": "Hans", "zh-Hant": "Hant",
}


# ---------------------------------------------------------------- text metrics

ARABIC_MARKS = re.compile("[ً-ٰٟ]")


def normalise(text):
    """NFKC, Arabic diacritics dropped (no PP-OCR dictionary has them), whitespace collapsed, case kept."""
    text = ARABIC_MARKS.sub("", unicodedata.normalize("NFKC", text))
    return re.sub(r"\s+", " ", text).strip()


def levenshtein(first, second):
    """Exact edit distance, bit-parallel (Myers/Hyyro) on Python big ints: a 3000-char page takes milliseconds."""
    if first == second:
        return 0
    if len(first) < len(second):
        first, second = second, first
    if not second:
        return len(first)
    width = len(second)
    mask = (1 << width) - 1
    last = 1 << (width - 1)
    occurrences = {}
    for index, char in enumerate(second):
        occurrences[char] = occurrences.get(char, 0) | (1 << index)
    positive, negative, score = mask, 0, width
    for char in first:
        equal = occurrences.get(char, 0)
        diagonal = equal | negative
        horizontal = (((equal & positive) + positive) ^ positive) | equal
        plus = negative | (~(horizontal | positive) & mask)
        minus = positive & horizontal
        if plus & last:
            score += 1
        elif minus & last:
            score -= 1
        plus = ((plus << 1) | 1) & mask
        minus = (minus << 1) & mask
        positive = minus | (~(diagonal | plus) & mask)
        negative = plus & diagonal
    return score


def levenshtein_reference(first, second):
    previous = list(range(len(second) + 1))
    for row, char in enumerate(first, 1):
        current = [row]
        for column, other in enumerate(second, 1):
            current.append(min(previous[column] + 1, current[-1] + 1, previous[column - 1] + (char != other)))
        previous = current
    return previous[-1]


def iou(first, second):
    """Rects are (x, y, width, height)."""
    left, top = max(first[0], second[0]), max(first[1], second[1])
    right = min(first[0] + first[2], second[0] + second[2])
    bottom = min(first[1] + first[3], second[1] + second[3])
    intersection = max(0, right - left) * max(0, bottom - top)
    union = first[2] * first[3] + second[2] * second[3] - intersection
    return intersection / union if union > 0 else 0.0


def match_boxes(gt_rects, ocr_rects, threshold=IOU_THRESHOLD):
    """Greedy one-to-one matching by decreasing IoU. Returns [(gt_index, ocr_index)]."""
    candidates = sorted(
        ((iou(gt, ocr), gt_index, ocr_index) for gt_index, gt in enumerate(gt_rects) for ocr_index, ocr in enumerate(ocr_rects)),
        reverse=True,
    )
    used_gt, used_ocr, pairs = set(), set(), []
    for overlap, gt_index, ocr_index in candidates:
        if overlap < threshold:
            break
        if gt_index not in used_gt and ocr_index not in used_ocr:
            used_gt.add(gt_index)
            used_ocr.add(ocr_index)
            pairs.append((gt_index, ocr_index))
    return pairs


def quad_to_rect(quad):
    xs, ys = [point[0] for point in quad], [point[1] for point in quad]
    return (min(xs), min(ys), max(xs) - min(xs), max(ys) - min(ys))


def gt_rect(line):
    if "box" in line:
        return tuple(line["box"])
    return quad_to_rect(line["quad"])


def percentile(values, fraction):
    ordered = sorted(values)
    return ordered[min(len(ordered) - 1, int(fraction * len(ordered)))]


# ---------------------------------------------------------------- scoring

def load_dataset(dataset_id, lang=None):
    directory = CACHE / dataset_id
    index_path = directory / "index.json"
    if not index_path.exists():
        sys.exit(f"{dataset_id} is not fetched: run `dataset.py fetch {dataset_id}`")
    samples = []
    for entry in json.loads(index_path.read_text())["samples"]:
        if lang and entry["lang"] not in lang.split(","):
            continue
        meta = json.loads((directory / f"{entry['sample']}.json").read_text())
        meta["image"] = directory / entry["image"]
        samples.append(meta)
    return samples


def load_results(path):
    results = {}
    for line in Path(path).read_text(encoding="utf-8").splitlines():
        if line.startswith("{"):
            record = json.loads(line)
            results[os.path.basename(record["file"])] = record
    return results


def score_sample(meta, result):
    """Raw counts for one image: detection tp/gt/ocr, line edits/chars (matched pairs), page edits/chars."""
    counts = {}
    gt_lines = [line for line in meta.get("lines", []) if normalise(line["text"])]
    if gt_lines:
        scale_x = result["imageWidth"] / meta["size"][0] if meta.get("size") else 1.0
        scale_y = result["imageHeight"] / meta["size"][1] if meta.get("size") else 1.0
        gt_rects = [(left * scale_x, top * scale_y, width * scale_x, height * scale_y) for left, top, width, height in map(gt_rect, gt_lines)]
        ocr_lines = result["lines"]
        ocr_rects = [(line["box"]["x"], line["box"]["y"], line["box"]["width"], line["box"]["height"]) for line in ocr_lines]
        pairs = match_boxes(gt_rects, ocr_rects)
        counts.update(tp=len(pairs), gt=len(gt_lines), ocr=len(ocr_lines), line_edits=0, line_chars=0)
        for gt_index, ocr_index in pairs:
            expected = normalise(gt_lines[gt_index]["text"])
            counts["line_edits"] += levenshtein(expected, normalise(ocr_lines[ocr_index]["text"]))
            counts["line_chars"] += len(expected)
    elif meta.get("text"):
        expected = normalise(meta["text"])
        actual = normalise("\n".join(line["text"] for line in result["lines"]))
        counts.update(page_edits=levenshtein(expected, actual), page_chars=len(expected))
        # reading order does not matter here: characters of the ground truth found anywhere in the output
        expected_bag = collections.Counter(expected.replace(" ", "").replace("\n", ""))
        actual_bag = collections.Counter(actual.replace(" ", "").replace("\n", ""))
        counts.update(bag_hits=sum((expected_bag & actual_bag).values()), bag_gt=sum(expected_bag.values()), bag_ocr=sum(actual_bag.values()))
    return counts


class Group:
    def __init__(self):
        self.images = 0
        self.sums = collections.Counter()
        self.det_ms, self.rec_ms = [], []

    def add(self, counts, result):
        self.images += 1
        self.sums.update(counts)
        self.det_ms.append(result["detMs"])
        self.rec_ms.append(result["recMs"])

    def summary(self):
        sums = self.sums

        def ratio(top, bottom):
            return sums[top] / sums[bottom] if sums[bottom] else None

        return {
            "images": self.images,
            "det_precision": ratio("tp", "ocr"),
            "det_recall": ratio("tp", "gt"),
            "line_cer": ratio("line_edits", "line_chars"),
            "page_cer": ratio("page_edits", "page_chars"),
            "char_recall": ratio("bag_hits", "bag_gt"),
            "char_precision": ratio("bag_hits", "bag_ocr"),
            "det_ms_median": percentile(self.det_ms, 0.5),
            "det_ms_p90": percentile(self.det_ms, 0.9),
            "rec_ms_median": percentile(self.rec_ms, 0.5),
            "rec_ms_p90": percentile(self.rec_ms, 0.9),
        }


def score(dataset_id, results_path, lang=None):
    samples = load_dataset(dataset_id, lang)
    results = load_results(results_path)
    groups = collections.OrderedDict()
    missing = []
    for meta in samples:
        result = results.get(meta["image"].name)
        if result is None:
            missing.append(meta["image"].name)
            continue
        counts = score_sample(meta, result)
        labels = ["all", f"lang={meta['lang']}", f"script={meta['script']}"]
        labels += [f"{key}={value}" for key, value in sorted(meta.get("tags", {}).items())]
        for label in labels:
            groups.setdefault(label, Group()).add(counts, result)
    return {
        "dataset": dataset_id,
        "results": str(results_path),
        "samples": len(samples),
        "missing": missing,
        "groups": {label: group.summary() for label, group in groups.items()},
    }


def percent(value):
    return "-" if value is None else f"{value * 100:.1f}"


def format_table(report):
    lines = [
        f"{report['dataset']}: {report['samples'] - len(report['missing'])}/{report['samples']} images scored from `{report['results']}`",
        "",
        "| group | n | det P % | det R % | line CER % | page CER % | char R % | char P % | detMs med/p90 | recMs med/p90 |",
        "|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|",
    ]
    for label, row in report["groups"].items():
        lines.append(
            f"| {label} | {row['images']} | {percent(row['det_precision'])} | {percent(row['det_recall'])} | {percent(row['line_cer'])} | {percent(row['page_cer'])}"
            f" | {percent(row['char_recall'])} | {percent(row['char_precision'])} | {row['det_ms_median']:.0f}/{row['det_ms_p90']:.0f} | {row['rec_ms_median']:.0f}/{row['rec_ms_p90']:.0f} |"
        )
    return "\n".join(lines)


def run_score(args):
    report = score(args.id, args.results, args.lang)
    print(format_table(report))
    if report["missing"]:
        print(f"\n{len(report['missing'])} images without result, e.g. {report['missing'][:3]}")
    if args.json:
        Path(args.json).write_text(json.dumps(report, indent=2, ensure_ascii=False))


def run_ocr(args):
    samples = load_dataset(args.id, args.lang)
    if args.limit:
        samples = samples[: args.limit]
    cli = Path(args.cli)
    if not cli.exists():
        sys.exit(f"{cli} not found: build the host CLI first (plugin-mnn/README.md)")
    name = args.name or f"{Path(args.det).stem}+{Path(args.rec).stem}"
    results_path = CACHE / args.id / "results" / f"{name}.jsonl"
    results_path.parent.mkdir(parents=True, exist_ok=True)
    command = [str(cli), "--det", args.det, "--rec", args.rec, "--dict", args.dict, "--runs", str(args.runs)]
    if args.max_side:
        command += ["--max-side", str(args.max_side)]
    if args.no_fix_rotation:
        command.append("--no-fix-rotation")
    images = [str(meta["image"]) for meta in samples]
    with results_path.open("w", encoding="utf-8") as output:
        for start in range(0, len(images), 200):
            completed = subprocess.run(command + images[start:start + 200], capture_output=True, text=True, check=False)
            if completed.returncode != 0:
                sys.exit(f"ppocr_cli failed ({completed.returncode}): {completed.stderr[-500:]}")
            for line in completed.stdout.splitlines():
                if line.startswith("{"):
                    output.write(line + "\n")
    print(f"results: {results_path}\n")
    args.results = results_path
    run_score(args)


# ---------------------------------------------------------------- tesseract baseline

TESSERACT_LANGS = {"en": "eng", "fr": "fra", "de": "deu", "es": "spa", "it": "ita", "pt": "por", "zh": "chi_sim", "zh-Hant": "chi_tra", "ja": "jpn", "ko": "kor",
                   "ru": "rus", "ar": "ara", "th": "tha", "hi": "hin", "vi": "vie", "id": "ind", "nl": "nld"}
# the app downloads from the 4.0.0 tag of these repositories (app/services/ocr.ts)
TESSDATA_REPOSITORIES = {"best": "tessdata_best", "standard": "tessdata", "fast": "tessdata_fast"}


def tessdata_directory(quality, languages):
    directory = CACHE / "tessdata" / quality
    directory.mkdir(parents=True, exist_ok=True)
    for language in languages:
        target = directory / f"{language}.traineddata"
        if not target.exists():
            url = f"https://github.com/tesseract-ocr/{TESSDATA_REPOSITORIES[quality]}/raw/4.0.0/{language}.traineddata"
            print(f"get {quality}/{language}.traineddata", file=sys.stderr)
            with http_open(url) as response:
                target.write_bytes(response.read())
    return directory


def tesseract_lines(tsv):
    """Group the words of the tesseract TSV output (level 5) into lines: text, mean confidence (0..1), box."""
    lines = collections.OrderedDict()
    for row in tsv.splitlines()[1:]:
        fields = row.split("\t")
        if len(fields) < 12 or fields[0] != "5" or not fields[11].strip():
            continue
        key = tuple(fields[1:5])
        left, top, width, height, confidence = (int(float(value)) if index < 4 else float(value) for index, value in enumerate(fields[6:11]))
        entry = lines.setdefault(key, {"words": [], "confidences": [], "boxes": []})
        entry["words"].append(fields[11].strip())
        entry["confidences"].append(max(confidence, 0) / 100)
        entry["boxes"].append((left, top, left + width, top + height))
    result = []
    for entry in lines.values():
        left = min(box[0] for box in entry["boxes"])
        top = min(box[1] for box in entry["boxes"])
        right = max(box[2] for box in entry["boxes"])
        bottom = max(box[3] for box in entry["boxes"])
        corners = [[left, top], [right, top], [right, bottom], [left, bottom]]
        result.append({"text": " ".join(entry["words"]), "confidence": round(sum(entry["confidences"]) / len(entry["confidences"]), 3),
                       "box": {"x": left, "y": top, "width": right - left, "height": bottom - top}, "quad": corners})
    return result


def run_tesseract(args):
    """Same results format as ppocr_cli. The time is the wall time of the tesseract process (start and traineddata load included), in recMs."""
    samples = load_dataset(args.id, args.lang)
    samples = [meta for meta in samples if meta["lang"] in TESSERACT_LANGS]
    if args.limit:
        samples = samples[: args.limit]
    tessdata = tessdata_directory(args.quality, sorted({TESSERACT_LANGS[meta["lang"]] for meta in samples}))
    name = args.name or f"tesseract-{args.quality}-psm{args.psm}"
    results_path = CACHE / args.id / "results" / f"{name}.jsonl"
    results_path.parent.mkdir(parents=True, exist_ok=True)
    with results_path.open("w", encoding="utf-8") as output:
        for meta in samples:
            command = ["tesseract", str(meta["image"]), "stdout", "-l", TESSERACT_LANGS[meta["lang"]], "--tessdata-dir", str(tessdata), "--psm", str(args.psm), "-c", "tessedit_create_tsv=1"]
            timings = []
            for _run in range(args.runs):
                started = time.perf_counter()
                completed = subprocess.run(command, capture_output=True, text=True, check=False)
                timings.append((time.perf_counter() - started) * 1000)
            if completed.returncode != 0:
                print(f"tesseract failed on {meta['image']}: {completed.stderr[-200:]}", file=sys.stderr)
                continue
            lines = tesseract_lines(completed.stdout)
            width, height = meta["size"]
            output.write(json.dumps({"file": Path(meta["image"]).name, "imageWidth": width, "imageHeight": height, "detMs": 0, "recMs": round(sorted(timings)[len(timings) // 2], 1),
                                     "detectedBoxes": len(lines), "lines": lines, "engine": "tesseract", "model": args.quality}, ensure_ascii=False) + "\n")
    print(f"results: {results_path}\n")
    args.results = results_path
    run_score(args)


# ---------------------------------------------------------------- http and ranged zip

def http_open(url, headers=None, attempts=6):
    for attempt in range(attempts):
        request = urllib.request.Request(url, headers={"User-Agent": "plugin-mnn-dataset/1", **(headers or {})})
        try:
            return urllib.request.urlopen(request, timeout=120)
        except urllib.error.HTTPError as error:
            if error.code not in (429, 500, 502, 503, 504) or attempt == attempts - 1:
                raise
            time.sleep(min(int(error.headers.get("Retry-After") or 2 ** attempt), 90))
        except urllib.error.URLError:
            if attempt == attempts - 1:
                raise
            time.sleep(2 ** attempt)


def http_get(url, headers=None):
    with http_open(url, headers) as response:
        return response.read()


def http_range(url, start, end):
    data = http_get(url, {"Range": f"bytes={start}-{end}"})
    if len(data) != end - start + 1:
        raise RuntimeError(f"{url} ignored the Range header")
    return data


def download(url, destination):
    with http_open(url) as response, open(destination, "wb") as output:
        while chunk := response.read(1 << 20):
            output.write(chunk)


class RangeZip:
    """Reads single entries of a remote zip (zip64 ok) with HTTP Range requests, without downloading the archive."""

    def __init__(self, url):
        self.url = url
        with http_open(url, {"Range": "bytes=0-0"}) as response:
            self.size = int(response.headers["Content-Range"].rsplit("/", 1)[1])
        tail_start = max(0, self.size - (1 << 17))
        tail = http_range(url, tail_start, self.size - 1)
        end = tail.rfind(b"PK\x05\x06")
        entries_total, directory_size, directory_offset = struct.unpack("<10xHII", tail[end:end + 20])
        if directory_offset == 0xFFFFFFFF:
            locator = tail.rfind(b"PK\x06\x07")
            (zip64_offset,) = struct.unpack("<8xQ", tail[locator:locator + 16])
            zip64 = tail[zip64_offset - tail_start:] if zip64_offset >= tail_start else http_range(url, zip64_offset, zip64_offset + 55)
            entries_total, directory_size, directory_offset = struct.unpack("<32xQQQ", zip64[:56])
        directory = tail[directory_offset - tail_start:directory_offset - tail_start + directory_size] if directory_offset >= tail_start else http_range(url, directory_offset, directory_offset + directory_size - 1)
        self.entries = {}
        position = 0
        while directory[position:position + 4] == b"PK\x01\x02":
            (method, crc, compressed, size, name_length, extra_length, comment_length, offset) = struct.unpack(
                "<6xH4xIIIHHH8xI", directory[position + 4:position + 46])
            name = directory[position + 46:position + 46 + name_length].decode("utf-8", "replace")
            extra = directory[position + 46 + name_length:position + 46 + name_length + extra_length]
            wide = self._zip64_values(extra)
            if size == 0xFFFFFFFF:
                size = wide.pop(0)
            if compressed == 0xFFFFFFFF:
                compressed = wide.pop(0)
            if offset == 0xFFFFFFFF:
                offset = wide.pop(0)
            self.entries[name] = (method, crc, compressed, size, offset)
            position += 46 + name_length + extra_length + comment_length

    @staticmethod
    def _zip64_values(extra):
        position = 0
        while position + 4 <= len(extra):
            header_id, length = struct.unpack("<HH", extra[position:position + 4])
            if header_id == 1:
                return list(struct.unpack(f"<{length // 8}Q", extra[position + 4:position + 4 + length]))
            position += 4 + length
        return []

    def read(self, name):
        method, crc, compressed, size, offset = self.entries[name]
        slack = 512
        blob = http_range(self.url, offset, min(self.size - 1, offset + 30 + len(name.encode()) + slack + compressed - 1))
        name_length, extra_length = struct.unpack("<HH", blob[26:30])
        start = 30 + name_length + extra_length
        raw = blob[start:start + compressed]
        if len(raw) < compressed:
            raw = http_range(self.url, offset + start, offset + start + compressed - 1)
        data = zlib.decompress(raw, -15) if method == 8 else raw
        if len(data) != size or zlib.crc32(data) != crc:
            raise RuntimeError(f"corrupt zip entry {name}")
        return data


# ---------------------------------------------------------------- sample writing

def image_size(data):
    if data[:8] == b"\x89PNG\r\n\x1a\n":
        return list(struct.unpack(">II", data[16:24]))
    position = 2
    while position + 9 < len(data):
        if data[position] != 0xFF:
            position += 1
            continue
        marker = data[position + 1]
        if 0xC0 <= marker <= 0xCF and marker not in (0xC4, 0xC8, 0xCC):
            height, width = struct.unpack(">HH", data[position + 5:position + 9])
            return [width, height]
        position += 2 + struct.unpack(">H", data[position + 2:position + 4])[0]
    return None


class Writer:
    def __init__(self, dataset_id, source):
        self.directory = CACHE / dataset_id
        self.directory.mkdir(parents=True, exist_ok=True)
        index_path = self.directory / "index.json"
        self.index = json.loads(index_path.read_text()) if index_path.exists() else {"id": dataset_id, "source": source, "samples": []}
        self.known = {entry["sample"] for entry in self.index["samples"]}

    def has(self, sample):
        return sample in self.known

    def add(self, sample, extension, image, lang, tags=None, text=None, lines=None, origin=None):
        meta = {"lang": lang, "script": SCRIPTS[lang], "tags": tags or {}, "size": image_size(image), "origin": origin}
        if text is not None:
            meta["text"] = text
        if lines:
            meta["lines"] = lines
        (self.directory / f"{sample}.{extension}").write_bytes(image)
        (self.directory / f"{sample}.json").write_text(json.dumps(meta, ensure_ascii=False, indent=1))
        if sample not in self.known:
            self.known.add(sample)
            self.index["samples"].append({"sample": sample, "image": f"{sample}.{extension}", "lang": lang, "script": SCRIPTS[lang], "tags": meta["tags"]})
        (self.directory / "index.json").write_text(json.dumps(self.index, ensure_ascii=False, indent=1))
        print(f"  {sample}", flush=True)


def pick(items, limit, group_of, seed=0):
    """Deterministic selection, round-robin over groups so every condition shows up."""
    groups = collections.defaultdict(list)
    for item in items:
        groups[group_of(item)].append(item)
    generator = random.Random(seed)
    queues = [generator.sample(group, len(group)) for _, group in sorted(groups.items(), key=lambda pair: str(pair[0]))]
    chosen = []
    while queues and len(chosen) < limit:
        queues = [queue for queue in queues if queue]
        for queue in queues:
            if len(chosen) < limit:
                chosen.append(queue.pop())
    return chosen


# ---------------------------------------------------------------- sources

SMARTDOC_URL = "https://zenodo.org/api/records/5293201/files/Dataset%20SmartDoc-QA.zip/content"
SMARTDOC_PREFIX = "Dataset SmartDoc-QA/"
SMARTDOC_NAME = re.compile(r"^([MS])_Img_(WP|Android)_D(\d+)_L(\d)_r(\d+)_a(-?\d+)_b(-?\d+)(?:_(Mb|Ob)(\d+))?$")
SMARTDOC_LIGHT = {"1": "daylight", "2": "daylight+neon", "3": "night+lamp", "4": "lamp+shadow", "5": "lamp+grid-shadow"}
SMARTDOC_DEVICE = {"WP": "nokia-lumia-920", "Android": "samsung-galaxy-s4"}


def fetch_smartdoc(limit, lang):
    if lang not in (None, "en"):
        sys.exit("smartdoc-qa is English only")
    archive = RangeZip(SMARTDOC_URL)
    items = []
    for name in archive.entries:
        match = re.match(rf"{re.escape(SMARTDOC_PREFIX)}Captured_Images/\w+_phone/Images/(.+)\.jpg$", name)
        parsed = SMARTDOC_NAME.match(match.group(1)) if match else None
        if parsed:
            items.append((name, match.group(1), parsed.groups()))
    writer = Writer("smartdoc-qa", "https://zenodo.org/records/5293201")
    def group_of(item):
        return (item[2][3], item[2][7] or "-")
    pages = {}
    for name, stem, (distortion, device, document, light, _distance, angle_a, angle_b, blur_kind, blur_level) in pick(items, limit, group_of):
        if writer.has(stem):
            continue
        if document not in pages:
            pages[document] = archive.read(f"{SMARTDOC_PREFIX}Ground_truth/page_{document}.txt").decode("utf-8-sig")
        blur = {"Mb": "motion-horizontal" if blur_level == "1" else "motion-2d", "Ob": "defocus", None: "none"}[blur_kind]
        tags = {
            "lighting": f"L{light}-{SMARTDOC_LIGHT[light]}", "blur": blur,
            "perspective": "parallel" if angle_a == angle_b == "0" else f"a{angle_a}_b{angle_b}",
            "distortion": "single" if distortion == "S" else "multiple", "device": SMARTDOC_DEVICE[device],
        }
        writer.add(stem, "jpg", archive.read(name), "en", tags, text=pages[document], origin=name)


XFUND_BASE = "https://github.com/doc-analysis/XFUND/releases/download/v1.0/"
XFUND_LANGS = ["zh", "ja", "es", "fr", "it", "de", "pt"]


def xfund_lines(segment, separator):
    """Segments are lines, except ~3% that span several: split those by their word boxes."""
    rows = []
    for word in segment["words"]:
        x0, y0, x1, y1 = word["box"]
        if rows and rows[-1]["box"][1] <= (y0 + y1) / 2 <= rows[-1]["box"][3]:
            row = rows[-1]
            row["box"] = [min(row["box"][0], x0), min(row["box"][1], y0), max(row["box"][2], x1), max(row["box"][3], y1)]
            row["words"].append(word["text"])
        else:
            rows.append({"box": [x0, y0, x1, y1], "words": [word["text"]]})
    if len(rows) <= 1:
        x0, y0, x1, y1 = segment["box"]
        return [{"text": segment["text"], "box": [x0, y0, x1 - x0, y1 - y0]}]
    return [{"text": separator.join(row["words"]), "box": [row["box"][0], row["box"][1], row["box"][2] - row["box"][0], row["box"][3] - row["box"][1]]} for row in rows]


def fetch_xfund(limit, lang):
    languages = [lang] if lang else XFUND_LANGS
    if not set(languages) <= set(XFUND_LANGS):
        sys.exit(f"xfund languages: {', '.join(XFUND_LANGS)}")
    writer = Writer("xfund", "https://github.com/doc-analysis/XFUND")
    items = []
    for language in languages:
        annotations = json.loads(http_get(f"{XFUND_BASE}{language}.val.json"))
        items += [(language, document) for document in annotations["documents"]]
    archives = {}
    for language, document in pick(items, limit, lambda item: item[0]):
        sample = document["id"]
        if writer.has(sample):
            continue
        if language not in archives:
            archives[language] = RangeZip(f"{XFUND_BASE}{language}.val.zip")
        archive = archives[language]
        name = next(entry for entry in archive.entries if entry.endswith(document["img"]["fname"]))
        separator = "" if language in ("zh", "ja") else " "
        lines = [line for segment in document["document"] for line in xfund_lines(segment, separator)]
        writer.add(sample, "jpg", archive.read(name), language, {"capture": "scan"}, lines=lines, origin=f"{language}.val.zip/{name}")


MDP_BASE = "https://huggingface.co/datasets/Delores-Lin/MDPBench/resolve/main/"
MDP_TEXT_BLOCKS = {
    "text_block", "title", "header", "footer", "figure_caption", "table_caption", "table_footnote", "figure_footnote",
    "page_footnote", "page_number", "equation_caption", "equation_explanation",
}
MDP_LANGS = {"jp": "ja", "zh-CHT": "zh-Hant"}


def mdp_tags(rest):
    rest = "_".join(rest).replace("flashlight_", "flashlight-").split("_")
    tags = {"capture": "photo"}
    place = next((token for token in rest if token in ("indoor", "outdoor")), None)
    condition = "underexposure" if "underexposure" in rest else "light"
    tags["lighting"] = f"{place}_{condition}" if place else condition
    tags["blur"] = "blur" if "blur" in rest else "none"
    tags["rotation"] = next((token for token in rest if token in ("top", "down", "left", "right", "oblique")), "none")
    for key, tokens in (("shadow", ("shadow",)), ("flash", ("flashlight-on", "flashlight-off")), ("deform", ("crease", "wrinkle", "bend-in", "bend-out", "hold"))):
        found = [token for token in rest if token in tokens]
        if found:
            tags[key] = "+".join(found)
    return tags


def fetch_mdpbench(limit, lang):
    source = CACHE / "mdpbench" / "_source" / "MDPBench_public.json"
    if not source.exists():
        source.parent.mkdir(parents=True, exist_ok=True)
        print("downloading MDPBench_public.json (73 MB)")
        download(MDP_BASE + "MDPBench_public.json", source)
    writer = Writer("mdpbench", "https://huggingface.co/datasets/Delores-Lin/MDPBench")
    items = []
    for page in json.loads(source.read_text(encoding="utf-8")):
        file_name = page["page_info"]["image_path"]
        stem = file_name.rsplit(".", 1)[0]
        prefix = stem.split("_")
        language = MDP_LANGS.get(prefix[0], prefix[0])
        if lang and language != lang:
            continue
        items.append((language, file_name, stem, prefix[1], prefix[3:], page))
    for language, file_name, stem, document_type, rest, page in pick(items, limit, lambda item: (item[0], bool(item[4]))):
        if writer.has(stem):
            continue
        blocks = [block for block in page["layout_dets"] if block["category_type"] in MDP_TEXT_BLOCKS and block.get("text")]
        blocks.sort(key=lambda block: (block.get("order") is None, block.get("order") or 0))
        tags = mdp_tags(rest) if rest else {"capture": "digital"}
        tags["doctype"] = document_type
        image = http_get(MDP_BASE + "MDPBench_img_public/" + urllib.parse.quote(file_name))
        writer.add(stem, file_name.rsplit(".", 1)[1].lower(), image, language, tags, text="\n".join(block["text"] for block in blocks), origin=file_name)


HF_ROWS = "https://datasets-server.huggingface.co/rows"


def hf_rows(dataset, config, offset, length):
    query = urllib.parse.urlencode({"dataset": dataset, "config": config, "split": "test" if dataset.startswith("openthaigpt") else "train", "offset": offset, "length": length})
    return json.loads(http_get(f"{HF_ROWS}?{query}"))


def fetch_arabic_books(limit, lang):
    if lang not in (None, "ar"):
        sys.exit("arabic-books is Arabic only")
    dataset = "freococo/ocr_arabic_books"
    splits = json.loads(http_get(f"https://datasets-server.huggingface.co/splits?dataset={dataset}"))["splits"]
    configs = sorted(entry["config"] for entry in splits if entry["config"] != "default")
    writer = Writer("arabic-books", "https://huggingface.co/datasets/" + dataset)
    generator = random.Random(0)
    totals = {}
    for index in range(limit):
        config = configs[index % len(configs)]
        if config not in totals:
            totals[config] = hf_rows(dataset, config, 0, 1)["num_rows_total"]
        offset = generator.randrange(totals[config])
        row = hf_rows(dataset, config, offset, 1)["rows"][0]["row"]
        sample = f"{config}_{offset}"
        if writer.has(sample):
            continue
        text = "\n".join(part for part in (row.get("page_header"), row["body"], row.get("footnotes")) if part)
        writer.add(sample, "jpg", http_get(row["image"]["src"]), "ar", {"capture": "scan", "book": config}, text=text, origin=f"{dataset}/{config}/{offset}")


def fetch_thai_eval(limit, lang):
    if lang not in (None, "th"):
        sys.exit("thai-eval is Thai only")
    dataset = "openthaigpt/thai-ocr-evaluation"
    writer = Writer("thai-eval", "https://huggingface.co/datasets/" + dataset)
    rows = []
    for offset in range(0, 1000, 100):
        page = hf_rows(dataset, "default", offset, 100)
        rows += page["rows"]
        if offset + 100 >= page["num_rows_total"]:
            break
    for entry in pick(rows, limit, lambda entry: entry["row"]["category"]):
        row = entry["row"]
        sample = f"thai_{entry['row_idx']:03d}"
        if not writer.has(sample):
            writer.add(sample, "png", http_get(row["image"]["src"]), "th", {"category": row["category"]}, text=row["text"], origin=f"{dataset}/{entry['row_idx']}")


SOURCES = {
    "smartdoc-qa": dict(fetch=fetch_smartdoc, default=30, summary="en | phone photos, 5 lights, motion/defocus blur, 5 camera tilts | page text"),
    "xfund": dict(fetch=fetch_xfund, default=14, summary="zh ja es fr it de pt | scanned forms | line boxes + text"),
    "mdpbench": dict(fetch=fetch_mdpbench, default=48, summary="17 langs incl. ar ru th hi ko | digital + real photos | page text"),
    "arabic-books": dict(fetch=fetch_arabic_books, default=10, summary="ar | clean book scans | page text"),
    "thai-eval": dict(fetch=fetch_thai_eval, default=104, summary="th | line/word crops: pdf, real, scene, handwritten | text"),
}


def run_list(_args):
    for dataset_id, source in SOURCES.items():
        index = CACHE / dataset_id / "index.json"
        fetched = len(json.loads(index.read_text())["samples"]) if index.exists() else 0
        print(f"{dataset_id:13} fetched={fetched:<4} default-limit={source['default']:<4} {source['summary']}")


def run_fetch(args):
    source = SOURCES[args.id]
    source["fetch"](args.limit or source["default"], args.lang)


# ---------------------------------------------------------------- selftest

def selftest():
    for first, second, expected in (("", "", 0), ("abc", "", 3), ("", "abc", 3), ("kitten", "sitting", 3), ("flaw", "lawn", 2), ("日本語", "日本", 1), ("same", "same", 0)):
        assert levenshtein(first, second) == expected, (first, second)
    generator = random.Random(1)
    for _ in range(300):
        first = "".join(generator.choice("abcde ") for _ in range(generator.randrange(0, 60)))
        second = "".join(generator.choice("abcde ") for _ in range(generator.randrange(0, 60)))
        assert levenshtein(first, second) == levenshtein_reference(first, second), (first, second)
    page = "".join(generator.choice("abcdefghij ") for _ in range(3000))
    noisy = "".join(char if generator.random() > 0.05 else "x" for char in page)
    start = time.perf_counter()
    distance = levenshtein(page, noisy)
    elapsed = time.perf_counter() - start
    assert levenshtein(page[:400], noisy[:400]) == levenshtein_reference(page[:400], noisy[:400])
    assert 0 < distance < 400
    assert elapsed < 0.5, f"3000 chars took {elapsed:.2f}s"
    assert normalise("  Ｈｅｌｌｏ \n\t World ") == "Hello World"
    assert normalise("A") != normalise("a")
    assert normalise("كِتَابٌ") == "كتاب"
    assert levenshtein(normalise("ﬁne"), "fine") == 0
    assert iou((0, 0, 10, 10), (0, 0, 10, 10)) == 1.0
    assert iou((0, 0, 10, 10), (20, 20, 5, 5)) == 0.0
    assert abs(iou((0, 0, 10, 10), (5, 0, 10, 10)) - 1 / 3) < 1e-9
    assert quad_to_rect([[2, 3], [12, 3], [12, 8], [2, 8]]) == (2, 3, 10, 5)
    # the second OCR box overlaps both GT boxes: the best IoU wins, each box used once
    assert sorted(match_boxes([(0, 0, 10, 10), (20, 0, 10, 10)], [(1, 0, 10, 10), (50, 50, 5, 5), (21, 0, 10, 10)])) == [(0, 0), (1, 2)]
    assert match_boxes([(0, 0, 10, 10)], [(8, 0, 10, 10)]) == []
    meta = {"size": [100, 100], "lines": [{"text": "hello", "box": [0, 0, 50, 10]}, {"text": "world", "box": [0, 20, 50, 10]}]}
    result = {"imageWidth": 200, "imageHeight": 200, "lines": [
        {"text": "hallo", "box": {"x": 0, "y": 0, "width": 100, "height": 20}},
        {"text": "noise", "box": {"x": 150, "y": 150, "width": 20, "height": 20}}]}
    counts = score_sample(meta, result)
    assert (counts["tp"], counts["gt"], counts["ocr"], counts["line_edits"], counts["line_chars"]) == (1, 2, 2, 1, 5), counts
    counts = score_sample({"text": "ab\ncd"}, {"imageWidth": 1, "imageHeight": 1, "lines": [{"text": "ab"}, {"text": "xd"}]})
    assert (counts["page_edits"], counts["page_chars"]) == (1, 5), counts
    assert percentile([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 0.5) == 6 and percentile([7], 0.9) == 7
    segment = {"box": [0, 0, 100, 50], "text": "ab cd", "words": [{"box": [0, 0, 20, 20], "text": "ab"}, {"box": [30, 25, 50, 45], "text": "cd"}]}
    assert [line["text"] for line in xfund_lines(segment, " ")] == ["ab", "cd"]
    assert mdp_tags(["outdoor", "underexposure", "flashlight-on", "top", "bend-in", "blur"]) == {
        "capture": "photo", "lighting": "outdoor_underexposure", "blur": "blur", "rotation": "top", "flash": "flashlight-on", "deform": "bend-in"}
    assert mdp_tags(["indoor", "underexposure", "flashlight", "off", "left"])["flash"] == "flashlight-off"
    assert image_size(b"\x89PNG\r\n\x1a\n\0\0\0\rIHDR\0\0\x01\x00\0\0\0\x80") == [256, 128]
    print(f"selftest ok (3000-char Levenshtein: {elapsed * 1000:.0f} ms)")


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    commands = parser.add_subparsers(dest="command", required=True)
    commands.add_parser("list").set_defaults(func=run_list)
    fetch = commands.add_parser("fetch")
    fetch.add_argument("id", choices=SOURCES)
    fetch.add_argument("--limit", type=int)
    fetch.add_argument("--lang")
    fetch.set_defaults(func=run_fetch)
    scoring = commands.add_parser("score")
    scoring.add_argument("id", choices=SOURCES)
    scoring.add_argument("results")
    scoring.add_argument("--lang")
    scoring.add_argument("--json")
    scoring.set_defaults(func=run_score)
    running = commands.add_parser("run")
    running.add_argument("id", choices=SOURCES)
    running.add_argument("--det", required=True)
    running.add_argument("--rec", required=True)
    running.add_argument("--dict", required=True)
    running.add_argument("--max-side", type=int)
    running.add_argument("--no-fix-rotation", action="store_true")
    running.add_argument("--runs", type=int, default=3)
    running.add_argument("--lang")
    running.add_argument("--limit", type=int)
    running.add_argument("--name")
    running.add_argument("--cli", default=str(DEFAULT_CLI))
    running.add_argument("--json")
    running.set_defaults(func=run_ocr)
    tesseract = commands.add_parser("tesseract", help="baseline: run the tesseract command line over a dataset and score it")
    tesseract.add_argument("id", choices=SOURCES)
    tesseract.add_argument("--quality", choices=sorted(TESSDATA_REPOSITORIES), default="best")
    tesseract.add_argument("--psm", type=int, default=3)
    tesseract.add_argument("--runs", type=int, default=1)
    tesseract.add_argument("--lang")
    tesseract.add_argument("--limit", type=int)
    tesseract.add_argument("--name")
    tesseract.add_argument("--json")
    tesseract.set_defaults(func=run_tesseract)
    commands.add_parser("selftest").set_defaults(func=lambda _args: selftest())
    arguments = parser.parse_args()
    arguments.func(arguments)


if __name__ == "__main__":
    main()
