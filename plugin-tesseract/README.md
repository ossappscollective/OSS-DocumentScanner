# plugin-tesseract

Tesseract OCR for the app: `ocrDocument(image, options, onProgress)` and `ocrDocumentFromFile(path, options, onProgress)`, same options (`DetectOptions` in `index.d.ts`) and result (`OCRData`, in `plugin-documentdetector/index.d.ts`, the PDF text layer reads it) as when it lived in `plugin-nativeprocessor`.
It is kept apart so that it can be removed when another OCR replaces it (it is only needed for languages like Vietnamese).

```
cpp/src/DocumentOCR.*                       the OCR: page rotation, text blocks, Tesseract on each of them, JSON result (shared by Android and iOS)
platforms/android/java                      com.akylas.tesseract.TesseractOcr: threads, callbacks, decoding of the file (EXIF rotation, size limits)
platforms/android/cpp                       JNI layer + CMake of libtesseract_ocr.so
platforms/ios/src                           ObjC++ TesseractOcr over cpp/src, build.xcconfig links the static libs of build/tesseract/ios
scripts/build-android-tesseract.sh          builds the minimal Tesseract + Leptonica of Android into build/tesseract/android
scripts/build-ios-tesseract.sh              same for iOS, simulator and Mac Catalyst into build/tesseract/ios
src-native/android                          Gradle project to build the aar alone (IDE, quick checks)
```

## Android

```sh
scripts/build-android-tesseract.sh       # once: downloads Tesseract 5.5.1 / Leptonica 1.85.0 (scripts/native-libs/versions.env) and builds them for arm64-v8a, armeabi-v7a, x86_64
```

Then the NativeScript CLI builds `plugin_tesseract.aar` from `platforms/android` like for the other plugins (`ns prepare android`). OpenCV comes from `plugin-opencv` (shared `libnsopencv.so`, a dependency in `package.json`: its aar must be built first, and it is not packaged here). x86 (32 bit) is not built, like in `plugin-opencv`.

`libtesseract_ocr.so` is what is left of the app that is specific to Tesseract. The libraries are as small as the behaviour allows:

- Tesseract without the legacy engine (`DISABLED_LEGACY_ENGINE`), so LSTM only: that is all the `tessdata_best` and `tessdata_fast` models are. A `tessdata` (standard) model has both engines and runs as LSTM, the result is the same text as with the legacy build. A model that only has the legacy engine (`osd`, `equ`) cannot be used any more: `DocumentOCR.cpp` returns no result for it (Tesseract would crash). `oem` has no effect.
- Leptonica without any image codec (no png, jpeg, tiff, webp, gif, zlib): only in-memory pixels are given to it.
- `-Os`, thin LTO, `-ffunction-sections`, hidden visibility and `--gc-sections` for the final link.
- No OpenMP (`--openmp on` builds with it, `libomp.so` is then the shared one of `plugin-opencv`: two static copies in one process abort at load). On a phone it made no difference to the speed of the LSTM (Vietnamese and German pages, tessdata best, within a few percent).

| libtesseract_ocr.so (stripped) | arm64-v8a | armeabi-v7a | x86_64 |
| --- | --- | --- | --- |
| Tesseract and Leptonica of `tesseract/android` (legacy engine, O3, png, jpeg, zlib, OpenMP), before | 2.82 MB | 2.05 MB | 3.05 MB |
| minimal (this plugin) | 1.67 MB | 1.19 MB | 1.74 MB |

The `tesseract/android` libs of the repo are the ones of a fork (`Tesseract4Android`) whose `ETEXT_DESC::progress_callback2` is a `std::function`, `DocumentOCR.cpp` now also works with the stock one (a function pointer) of the sources built here. They are not used on Android any more.

## iOS

`platforms/ios/src` is compiled into the app target by NativeScript, like in `plugin-documentdetector`: the ObjC++ class `TesseractOcr` over `cpp/src` (symlinked as `src/src`). OpenCV comes from `plugin-opencv` (`opencv2.xcframework`, added once by the CLI whoever ships it). The OpenCV framework has no `imgcodecs`, so `UIImageToMat` does not exist: `TesseractOcr.mm` draws the `CGImage` into a `CV_8UC4` mat itself (`plugin-documentdetector` has its own copy of the old helpers, they are not shared).

```sh
scripts/build-ios-tesseract.sh       # once: the same minimal Tesseract 5.5.1 / Leptonica 1.85.0 as on Android (LSTM only, no codec, no OpenMP, -Os) into build/tesseract/ios
```

`build.xcconfig` links `build/tesseract/ios/lib/lib{tesseract,leptonica}-{ios,sim,catalyst}.a` (iOS arm64, simulator arm64 + x86_64, Mac Catalyst arm64 + x86_64, `--catalyst off` skips the last one; the Catalyst and x86_64 simulator libs are only checked with a small clang link test, not in an app build). No libpng. `--lto on` makes archives only the Xcode that built them can link, for ~100 KB: off by default.

The `build.xcconfig` of every plugin is merged by the CLI: a key set by the first plugin wins, **unless its value starts with `$(inherited)`**, then the following plugins add to it. So `HEADER_SEARCH_PATHS` and `LIBRARY_SEARCH_PATHS` must start with `$(inherited)` in all plugins, otherwise only one plugin keeps its paths.

The old `tesseract/ios` libs (legacy engine, `-O3`, png) work too, with the previous `build.xcconfig`:

```
HEADER_SEARCH_PATHS = $(inherited) $(ROOT)/tesseract/ios/include/** $(ROOT)/tesseract/ios/include/tesseract $(ROOT)/tesseract/ios/include/tesseract/include $(ROOT)/plugin-tesseract/platforms/ios/src/src $(ROOT)/cpp/src/include
LIBRARY_SEARCH_PATHS = $(inherited) $(ROOT)/tesseract/ios/lib/**
OTHER_LDFLAGS[sdk=iphoneos*] = $(inherited) -lc++ -lleptonica-ios -lpng16-ios -ltesseract-ios
(simulator: -ltesseract-sim -lpng16-sim -lleptonica-sim, macosx: -ltesseract-catalyst -lpng16-catalyst -lleptonica-catalyst)
```

Measured on an arm64 Release build of the app (same everything else, `-dead_strip`, unsigned), executable of the app:

| | with the old `tesseract/ios` libs | with the minimal libs |
| --- | --- | --- |
| `nsdocumentscanner` | 20,491,984 B | 19,934,736 B |
| same, `strip -S -x` | 18,167,552 B | 17,546,152 B |
| Tesseract + Leptonica + `DocumentOCR` + `TesseractOcr` linked (link map) | | ~1.3 MB |

The archives are much smaller (`libtesseract-ios.a` 152 MB -> 3.8 MB, `libleptonica-ios.a` 8.8 MB -> 3.2 MB) but the linker already only kept what the OCR calls, so the gain in the app is ~0.6 MB. The OCR output is the same: byte for byte the same JSON (boxes, confidences, text) on an iPhone 12 for a Vietnamese and an English photo, tessdata `best`, `fast` and `standard`; 4 to 7 % slower with `-Os` than with the old `-O3` libs. Leptonica without TIFF prints `Error in pixReadMemTiff: function not present` (and 3 more lines) to stderr each time a `TessBaseAPI` is created: it is Tesseract's debug-pixa fonts, never used here.
