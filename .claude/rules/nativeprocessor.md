---
paths:
    - "plugin-nativeprocessor/**"
    - "cpp/**"
---

# plugin-nativeprocessor (native plugin)

Camera frame analysis, document detection, OCR, QR code and PDF utilities for both apps. TS entry points: `index.android.ts`, `index.ios.ts`, `index.d.ts` (the API both implement), `CropView.ts`.

## Where the code lives

- `platforms/android/java` (Java/Kotlin) and `platforms/android/cpp` (JNI + CMake). `include.gradle` holds the Gradle config; `native-api-usage.json` the declared native APIs.
- `platforms/ios/src`: Swift, Objective-C++ (`OpencvDocumentProcessDelegate.mm`), plus `Podfile` and `build.xcconfig` one level up.
- `cpp/src` at the repo root: the C++ shared by both platforms, symlinked into the Android and iOS sources. Edit it there.
- `src-native/android`: a Gradle project for the IDE. Its `java` and `cpp` are symlinks to `platforms/android`, and its `settings.gradle` points at checkouts outside this repo (`ui-cameraview`, `NativeScript`).
- `typings/`: the `*.ios.d.ts` files come from the `typings.yml` workflow (one run per app). Check that before editing one by hand.
- `opencv/`, `tesseract/` (repo root, not in git) and the `zxingcpp` submodule are linked into `platforms/`. Without them the native build fails: `scripts/native-libs/fetch.sh`, see `scripts/native-libs/README.md`.

## Built once per app

Only CardWallet is built with QR code / barcode support (zxing-cpp), so the plugin is compiled differently for each app:

- Android: `nativescript.config.js` sets `aarSuffix` (`-documentscanner` / `-cardwallet`), so each app gets its own `plugin_nativeprocessor_<app>.aar` (a gitignored build artifact). CardWallet passes `-PwithQRCode`, which `include.gradle` turns into the CMake flag `-DWITH_QRCODE=1`.
- iOS: CardWallet sets `-DWITH_QRCODE` in `App_Resources/cardwallet/iOS/build.xcconfig` and its `Podfile`, and `platforms/ios/Podfile` adds the `zxing-cpp/CoreZint` pod only when `APP_ID` is `com.akylas.cardwallet`.
- So code under `#ifdef WITH_QRCODE` must compile both with and without it. A change in `cpp/` or `platforms/` can break one app and not the other: build both, or say which one was not built.

## Rules

- A class or member that TS code reaches through the native bridge must be declared in `platforms/android/native-api-usage.json`, in the same commit. A miss is not a build error, it is `undefined` on device. The classes keep the package `com.akylas.documentscanner` in both apps: only the aar file name changes.
- Native source changes (Java/Kotlin/C++/Swift/Objective-C++) take effect only after a native rebuild of the app. A TS-only run does not prove them: run the app on a device for the platform you touched, with the env of the app you target (`running-the-app.md`, "Two apps, one repo" in `CLAUDE.md`).
- The repo eslint config ignores this plugin: keep to the style of the surrounding file.
