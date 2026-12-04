# demo-android

Native Android demo (Kotlin + JNI + CMake, no NativeScript) of the PP-OCR pipeline of `../cpp/src` on MNN, and of Tesseract called as the app does, to time them on the same device.
It draws the result over an image and has a benchmark mode whose output has the format of the host command line.

```
app/src/main/cpp/ppocr_jni.cpp   JNI bridge, bitmap (RGBA_8888, any stride) -> RGB cv::Mat
app/src/main/cpp/tess_jni.cpp    Tesseract the way plugin-nativeprocessor calls it (see Tesseract below)
.../OcrEngine.kt                 OcrEngine(det, rec, dict, OcrOptions).recognize(bitmap): OcrResult (lines, detMs, recMs)
.../TessEngine.kt                TessEngine(dataPath, language).recognize(bitmap): same OcrResult
.../ImageLoader.kt               decode with EXIF orientation, 1/2, 1/4... of the size only above 24 MP
.../Bench.kt                     model sets, benchmark, jsonl writer
.../MainActivity.kt, OverlayView.kt   the UI
```

## Build

AGP 8.2.2, Kotlin 1.9.10, NDK 27.3.13750724 (as `plugin-nativeprocessor`), ABIs `arm64-v8a` and `armeabi-v7a`.
MNN 3.6.2 prebuilt `libMNN.so` (copied in the APK) and the repo OpenCV (`../../opencv/android`, static, core + imgproc) are linked.
The Android release has no headers: they come from the MNN sources at the same tag, shared with `scripts/build-mnn-ios.sh`.

```sh
cd plugin-mnn
scripts/fetch-mnn.sh android
git clone --depth 1 --branch 3.6.2 https://github.com/alibaba/MNN build/MNN-src     # skip if build/MNN-src exists
export ANDROID_HOME=~/Library/Android/sdk
cd demo-android && ./gradlew assembleRelease          # or assembleDebug
```

`release` is signed with the debug key and optimized: use it for timings. The debug APK compiles the native code with -O2 too.

## Models

The models are not in the APK. A set is a directory of the app external files dir:

```
/sdcard/Android/data/com.akylas.mnnocrdemo/files/models/<set>/{det.mnn,rec.mnn,dict.txt}
```

```sh
scripts/fetch-models.sh multi_PP-OCRv6_det_tiny multi_PP-OCRv6_rec_tiny
scripts/android-bench.sh push-set v6-tiny          # presets: v6-tiny v6-small v6-medium v5-latin, or: push-set NAME det.mnn rec.mnn dict.txt
```

adbd must not run as root (the emulator default): the app cannot read files pushed by root. Run `adb unroot` first.

## Tesseract

Same binaries and headers as `plugin-nativeprocessor` (`../../tesseract/android`, 5.5.1; the host command line is 5.5.4), in the same `libmnnocr.so`:
two libraries with a static OpenMP runtime (OpenCV and Tesseract bring it) abort the process when the second one loads, so there is only one.
`tess_jni.cpp` does what `DocumentOCR::detectTextImpl` does with the options of `app/services/ocr.ts`: gray, adaptive threshold (339, 47), 15 px white border,
a new `TessBaseAPI` for every image (`Init` with the traineddata is part of the time), `PSM_AUTO`, `OEM_DEFAULT`, `user_defined_dpi` 300, text lines (`RIL_TEXTLINE`),
the same filters (confidence, length, repeated i/l), and a second try on the inverted image when nothing is found. The app's other paths are not reproduced (no contours, no rotation).
Lines are the text lines, a box is its own quad, the confidence is 0..1 like PP-OCR.

Times in the jsonl: `detMs` is the preprocessing, `recMs` is `Init` + recognition (what the app pays), `initMs` is the `Init` part of `recMs`. `detMs + recMs` is the total for both engines.

```sh
scripts/fetch-tessdata.sh best eng                      # 4.0.0 tag of tessdata_best / tessdata (standard) / tessdata_fast, like the app: models/cache/tessdata/<quality>/
scripts/android-bench.sh [-s serial] push-tessdata best eng
scripts/android-bench.sh [-s serial] run --engine tesseract --set best --lang eng --images ~/photos --runs 4     # --lang eng+fra for several
```

Result: `tesseract-<quality>-<lang>-<timestamp>.jsonl` (fields `engine`, `model` = `best/eng`, `tessdata`, `language`, `initMs`), scored like the others with `dataset/dataset.py score`.
By hand: `--es engine tesseract --es set best --es lang eng` in the `am start` below.

## UI

Pick the engine (PP-OCR or Tesseract, the list of sets follows: `<quality>/<lang>` for Tesseract), then `Image` (system picker, runs right away), `Sample` (bundled image) or `Run` (again, with the controls: threads (auto = the big cores of a big.LITTLE phone), fp16, Fix rotation, detection max side 960/1280/1600/1920/2560, default 1920).
The image is shown with a white pill with the text over each detected quad, the list of lines is below, with the detected rotation (`rot`, degrees clockwise applied to the input, quads stay in input coordinates), det / rec / total time and the number of lines.

## Benchmark

Every jpg/png of `<files>/bench/`, `runs` runs each (the first is a warm-up, the det / rec time is the median of the others, a single run is kept as is),
written to one `<files>/bench-results/<set>-<maxSide>-<yyyyMMdd-HHmmss>.jsonl` per max side (a list gives the whole curve in one run): one line per image like `ppocr_cli` (`file`, `imageWidth`, `imageHeight`, `detMs`, `recMs`, `detectedBoxes`,
`rotation`, `lines[{text,confidence,box,quad}]`) plus `engine`, `model`, `device`, `fp16`, `fixRotation`, `threads`, `maxSide`. Images are the EXIF-rotated size, so `imageWidth` is the same as the CLI.

From the host, on any device with USB debugging (push images and set, run, wait, pull):

```sh
scripts/android-bench.sh [-s serial] run --set v6-tiny --images ~/photos --runs 4 [--threads 0|1..8 | --cores 6,7] [--fp16] [--no-fix-rotation] [--max-side 1920 | --max-sides 960,1920,2560] [--out dir]
```

Or by hand: `adb push` the images into `.../files/bench/`, then

```sh
adb shell am start -n com.akylas.mnnocrdemo/.MainActivity --ez bench true --es set v6-tiny [--ei runs 4] [--ei threads 4] [--ez fp16 true] [--ez fixRotation false] [--ei maxSide 1920 | --es maxSides 960,1920,2560]
adb shell cat /sdcard/Android/data/com.akylas.mnnocrdemo/files/bench-results/status.txt     # running | done <file> [<file>...] | error <message>
adb pull /sdcard/Android/data/com.akylas.mnnocrdemo/files/bench-results/
```

The `Bench` button does the same with the controls of the screen. Logs: `adb logcat -s MnnOcr`.
