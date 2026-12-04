# plugin-mnn

[MNN](https://github.com/alibaba/MNN) inference for NativeScript, with a PP-OCR (det + rec) pipeline on top to replace Tesseract.
Work in progress: this is the host/native test bench first, the NativeScript plugin API comes after.

```
cpp/src/MNNModel.*   one MNN model, float NCHW in/out, dynamic input shape
cpp/src/PPOcr.*      PP-OCR pipeline: DB detection, perspective crop, CTC recognition. Lines come with a quad and a bounding box
cpp/cli/ocr_cli.cpp  host command line: JSON lines on stdout, optional overlay images
models/manifest.json pinned PP-OCR MNN models and dictionaries (RapidOCR v3.10.0, SHA256)
scripts/             fetch-mnn.sh (MNN release per platform), fetch-models.sh, fetch-tessdata.sh (Tesseract baseline of the Android demo)
```

## Host build and run (macOS)

Needs `cmake` and OpenCV (4.x or 5.x) installed. On the phones the pipeline links the OpenCV of the app (`opencv-mobile`), it only uses `core` and `imgproc`.

```sh
scripts/fetch-mnn.sh macos
scripts/fetch-models.sh multi_PP-OCRv6_det_tiny multi_PP-OCRv6_rec_tiny      # --list for all the models
cmake -S cpp -B build/host -DCMAKE_BUILD_TYPE=Release -DMNN_FRAMEWORK_DIR=$(echo $PWD/build/mnn/macos/*/Dynamic)
cmake --build build/host

build/host/ppocr_cli --det models/cache/PP-OCRv6_det_tiny.mnn --rec models/cache/PP-OCRv6_rec_tiny.mnn \
    --dict models/cache/ppocrv6_tiny_dict.txt --runs 3 --viz /tmp/viz image.jpg | grep '^{'
```

MNN prints a device line on stdout, hence the `grep`. `--max-side` sets the detection size (960 misses small text on phone photos, 1920 is a better start), `--fp16` lets MNN use fp16 kernels, `--no-fix-rotation` disables the 90/180/270 page rotation fix (on by default, `rotation` is in the output).

## Android plugin

`platforms/android/plugin_mnn.aar` holds the Kotlin class `com.akylas.mnn.MNNOcr`, its JNI layer over `cpp/src` (`src-native/android/mnn/src/main/cpp`) and the prebuilt `libMNN.so`.
OpenCV (core + imgproc) comes from `plugin-opencv` (shared `libnsopencv.so` through prefab, build `plugin-opencv/scripts/build-android-aar.sh` first). It is not packaged in `plugin_mnn.aar`: the app needs `plugin_opencv.aar` too (OpenCV and the OpenMP runtime once per process). `demo-android` still links its own static OpenCV.

```sh
scripts/build-android-aar.sh     # fetches MNN 3.6.2 (libMNN.so + headers), runs gradle, copies the aar to platforms/android/
```

Needs the Android SDK (`ANDROID_HOME`, default `~/Library/Android/sdk`) with NDK 27.3.13750724 and JDK 17.
ABIs: `arm64-v8a` and `armeabi-v7a`, the MNN release has no x86 / x86_64. An app that also ships x86_64 builds and starts: the libraries are only loaded by `new MNNOcr(...)`, which then throws an `IllegalStateException` naming the supported ABIs.
`recognizeFile` does not apply the EXIF orientation (the app does it), and decodes at 1/2, 1/4... above 24 MP: the coordinates are those of the decoded image.

## iOS plugin

`platforms/ios/src` is compiled into the app target by NativeScript, like `plugin-documentdetector`: the ObjC++ class `MNNOcrNative` over `cpp/src` (symlinked as `src/src`). `module.modulemap` exposes it to JS.
Two xcframeworks are linked: `MNN.xcframework` (dynamic, CPU only, device + simulator arm64, 2.3 MB per slice, iOS 16+) and `opencv2.xcframework` (symlink to the repo's static one: NativeScript skips a framework whose name was already added by another plugin, so it is linked once).

```sh
scripts/build-mnn-ios.sh xcframework     # builds MNN 3.6.2 from source for both slices into platforms/ios/MNN.xcframework
```

A dynamic framework is used because a static `libMNN.a` registers its ops from static initializers and needs `-force_load`, which a plugin cannot set from its `build.xcconfig`.
`recognizeFile` reads the stored pixels (the EXIF orientation is not applied, like on Android), `recognizeImage` draws the `UIImage`, so its orientation is applied. Results are delivered on the main queue.
Automatic threads (`threads` 0) use every core on iOS (`hw.ncpu`): threads cannot be pinned and, measured on an iPhone 12 (2 P + 4 E cores), 6 threads take 15% less than the 2 performance cores, unlike on Android where the little cores slow the big ones down (`scripts/ios-device-bench.sh --threads-sweep`).
Needs the Xcode command line tools and `cmake`. The plugin sources were checked with a throwaway Xcode project (not in the repo) on the iOS 18.6 and 27 simulators and with a device build.
