# demo-ios

Native iOS demo (SwiftUI + Objective-C++, no NativeScript) to compare two OCR engines on the same image:

- **MNN PP-OCR**: `../cpp/src/*.cpp` compiled into the app through `Sources/Bridge/MNNOcrBridge.mm`, static MNN, OpenCV of the repo.
- **Apple Vision**: `VNRecognizeTextRequest`, `.accurate`, automatic language detection (or `recognitionLanguages`).

Both return the same model (text, confidence, quad in image pixels, box) and timings. The UI draws a rounded white pill on every line (Live Text look), lists the lines, and shows `supportedRecognitionLanguages` of the Vision revision in use.
A benchmark mode writes the same JSON lines as the host command line (`cpp/cli/ocr_cli.cpp`).

## Build

Needs Xcode, `xcodegen` (`brew install xcodegen`), `cmake`, and the repo OpenCV at `../../opencv/ios/opencv2.xcframework` (opencv-mobile, ships the `ios-arm64` and `ios-arm64_x86_64-simulator` slices; the demo only uses core + imgproc).

MNN is linked statically from `../build/mnn-ios/<device|sim|prebuilt>/{include,lib/libMNN.a}`:

```sh
../scripts/build-mnn-ios.sh sim        # arm64 simulator (Apple silicon), builds MNN 3.6.2 from source, CPU only
../scripts/build-mnn-ios.sh device     # arm64 iphoneos, same
../scripts/build-mnn-ios.sh prebuilt   # official release (fetch-mnn.sh ios): device only, CPU + Metal, bigger
xcodegen generate                      # the .xcodeproj is generated and gitignored
```

Simulator (Apple silicon, arm64 only):

```sh
xcodebuild -project MNNOCRDemo.xcodeproj -scheme MNNOCRDemo -sdk iphonesimulator -configuration Release \
    -destination 'generic/platform=iOS Simulator' -derivedDataPath build/DerivedData ARCHS=arm64 ONLY_ACTIVE_ARCH=NO build
xcrun simctl install booted build/DerivedData/Build/Products/Release-iphonesimulator/MNNOCRDemo.app
```

Device:

```sh
xcodebuild -project MNNOCRDemo.xcodeproj -scheme MNNOCRDemo -sdk iphoneos -configuration Release \
    -destination 'generic/platform=iOS' -derivedDataPath build/DerivedData-device DEVELOPMENT_TEAM=<team id> build
```

Add `MNN_DEVICE_VARIANT=prebuilt` to link the official prebuilt MNN instead of `device`. Use `CODE_SIGNING_ALLOWED=NO` instead of the team to only check that it compiles.

Always build Release for timings: Debug is several times slower.

### Signing

Nothing is hard-coded. Either pass `DEVELOPMENT_TEAM=<team id>` to `xcodebuild` (or set it in the Xcode target), or copy `Config/Local.xcconfig.example` to `Config/Local.xcconfig` (gitignored). The bundle id is `com.akylas.mnnocrdemo`, change it with `PRODUCT_BUNDLE_IDENTIFIER=...` if it is taken for your team.

MNN registers its ops from static initializers, so the app links it with `-force_load`.

## Files in the app Documents folder

Models are not bundled, copy them into the container. The Documents folder is exposed in the Files app and in Finder (device, File Sharing).

```
Documents/
  models/<set>/det.mnn rec.mnn dict.txt    one folder per model set, listed in the MNN options
  images/                                  images offered by the "Documents" menu
  bench/                                   jpg/png processed by the benchmark
  bench-results/<engine>-<tag>-<yyyyMMdd-HHmmss>.jsonl
```

From `../models/cache` (`../scripts/fetch-models.sh` downloads them), for example:

| set | det.mnn | rec.mnn | dict.txt |
| --- | --- | --- | --- |
| v6_tiny | PP-OCRv6_det_tiny.mnn | PP-OCRv6_rec_tiny.mnn | ppocrv6_tiny_dict.txt |
| v6_small | PP-OCRv6_det_small.mnn | PP-OCRv6_rec_small.mnn | ppocrv6_dict.txt |
| v5_latin | ch_PP-OCRv5_det_mobile.mnn | latin_PP-OCRv5_rec_mobile.mnn | ppocrv5_latin_dict.txt |

Simulator copy: `D=$(xcrun simctl get_app_container booted com.akylas.mnnocrdemo data)/Documents`, then `cp` into `$D/models/<set>/` and `$D/images/`.
The EXIF orientation of every image is applied before OCR, the coordinates are in pixels of the upright image.

## Benchmark

The Benchmark button (and `-bench YES`) processes every jpg/png of `Documents/bench`, N runs each (the first one is a warm-up and is not counted, unless N is 1), with the engine and options selected. It writes one JSON object per image to `Documents/bench-results/`, same fields as the host command line: `file` (basename), `imageWidth`, `imageHeight`, `detMs`, `recMs` (median), `detectedBoxes`, `rotation`, `lines[{text,confidence,box,quad}]`, plus `engine` (`mnn`|`vision`), `model`, `device`, `fp16`, `threads`, `maxSide`, `fixRotation`.
For Vision the whole time is in `recMs` (`detMs` is 0), `rotation` is 0 and `fp16`, `threads`, `maxSide`, `fixRotation` are `null`.

`rotation` is the clockwise angle (0/90/180/270) the MNN engine applied to read the page upright (option "Fix rotation", on by default, `-fixRotation NO` to turn it off). Quads and boxes stay in the input image coordinates, and `detMs` then includes the orientation estimation.

The default detection max side is 1920 (960 misses small text on full pages). Presets in the UI: 960, 1280, 1600, 1920, 2560.

**Sweep** (MNN): `-maxSides 960,1920,2560`, or the "Benchmark max sides" field, writes one file per value, `<engine>-<set>-<maxSide>-<timestamp>.jsonl`, so one run gives the whole curve. Without it the selected max side is used (the file name has it too). Vision runs once (`vision-<tag>-<timestamp>.jsonl`).

Launch arguments (also usable from Xcode scheme arguments or `simctl launch`): `-engine mnn|vision`, `-set <set>`, `-maxSide N`, `-maxSides N,N,...` (bench sweep), `-fixRotation YES|NO`, `-threads N` (0 = automatic, the default: all the cores, see below), `-benchThreads 1,2,4,0` (MNN: compares thread counts, one file per value, the runs alternate between them on every image), `-fp16 YES`, `-languages "en-US,fr-FR"`, `-autoDetect YES|NO`, `-image <file of images/ or bench/>`, `-run YES` (one image, prints the JSON line on stderr), `-bench YES`, `-benchRuns N`, `-exitWhenDone YES` (the process ends after the work, so that `devicectl ... --console` returns).
The JSON lines also have `thermalState` (`ProcessInfo.ThermalState`: 0 nominal, 1 fair, 2 serious, 3 critical): an iPhone slows down after a minute of work, compare configurations in the same run (`-benchThreads`, `-maxSides`), not in separate ones.

On a booted simulator, `../scripts/ios-bench.sh` copies images and a model set into the container, launches, waits for the jsonl and copies it back to `../build/ios-bench/`:

```sh
../scripts/ios-bench.sh --engine mnn --preset v6_tiny --images /path/to/images --runs 5
../scripts/ios-bench.sh --engine mnn --preset v6_tiny --images /path/to/images --max-sides 960,1920,2560   # one jsonl per max side
../scripts/ios-bench.sh --engine mnn --preset v6_tiny --images /path/to/images --no-fix-rotation
../scripts/ios-bench.sh --engine vision --images /path/to/images
```

On a physical iPhone (unlocked, trusted, Developer Mode on; `xcrun devicectl list devices` shows it as `connected` or `available (paired)`), `../scripts/ios-device-bench.sh` does the same with `devicectl` (copy into the app container, `process launch --console`, copy back), results in `../build/ios-device-bench/`:

```sh
../scripts/ios-device-bench.sh --team <team id> --build         # xcodegen + Release build + install (a first install may fail once, it retries)
../scripts/ios-device-bench.sh --info                           # iOS version, Vision revision and recognition languages
../scripts/ios-device-bench.sh --engine mnn --preset v6_tiny --images /path/to/images --runs 5 [--threads 0] [--threads-sweep 1,2,4,6,0]
../scripts/ios-device-bench.sh --engine mnn --preset v5_korean --images /path/to/images          # v5_<script>: arabic cyrillic devanagari korean th ta el latin ...
../scripts/ios-device-bench.sh --engine vision --images /path/to/images --languages ko-KR --auto-detect NO
```

The script copies the whole `Documents` tree in one `devicectl device copy to`: with `--remove-existing-content` devicectl empties all of `Documents`, not only the destination. The app keeps the screen awake while it runs, the phone must stay unlocked.

The simulator is not representative for timings (Vision especially), measure on a device.
