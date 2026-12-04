# plugin-opencv

OpenCV for the native code of the other plugins (`plugin-documentdetector`, `plugin-mnn`...). No JavaScript API: the plugin only ships the libraries and the headers, so that the app holds **one** OpenCV and **one** OpenMP runtime.

OpenCV is the one of the repo: `opencv/android` and `opencv/ios` (opencv-mobile, headers say 4.12.0), modules `core`, `imgproc`, `photo`, plus KleidiCV on arm64. Those folders are gitignored, they are not part of this plugin.

## Android

`platforms/android/plugin_opencv.aar` (`scripts/build-android-aar.sh`) holds, for arm64-v8a, armeabi-v7a and x86_64:

- `libnsopencv.so`: OpenCV as one shared library. Only the symbols listed in `exports/<abi>.txt` are exported, the linker drops the rest (`--gc-sections`), so it is as small as the static code the consumers kept before. `ns` prefix: it can sit next to any other `libopencv_*.so` an app could ship.
- `libomp.so`: the NDK OpenMP runtime, linked dynamically by `libnsopencv.so`. OpenMP (`cv::parallel_for_`) must exist once per process: two statically linked copies abort at load.
- a prefab package `opencv` (module `nsopencv`) with the headers.

x86 (32 bit) is not built: the prebuilt x86 OpenCV archives are not position independent.

### Linking a native library against it

Gradle (library module), see `plugin-mnn/src-native/android`:

```gradle
// settings.gradle: dependencyResolutionManagement { repositories { flatDir { dirs "<path>/plugin-opencv/platforms/android" } } }
android {
    buildFeatures { prefab true }
    // the app gets libnsopencv.so from plugin_opencv.aar, not from the consumer aar
    packaging { jniLibs { excludes += ["**/libnsopencv.so"] } }
}
dependencies { implementation(name: 'plugin_opencv', ext: 'aar') }
```

CMake: `find_package(opencv REQUIRED CONFIG)`, `target_link_libraries(mylib opencv::nsopencv)`. No `-fopenmp`, no static OpenCV, no `-static-openmp`: a consumer using OpenMP itself (Tesseract) links `libomp.so` dynamically (`-fopenmp`, without `-static-openmp`).

At runtime load `omp`, `nsopencv`, then the consumer library (`System.loadLibrary`), see `MNNOcr.kt`. The consumer must not package any of them.

### Exports: when a consumer fails to link

A consumer calling an OpenCV function that is not in `exports/<abi>.txt` fails with `undefined symbol: cv::...` when it is linked (or at load, with a stale aar). To regenerate:

```sh
scripts/gen-opencv-exports.sh            # all ABIs, or: scripts/gen-opencv-exports.sh arm64-v8a
scripts/build-android-aar.sh             # then rebuild the consumers' aar
```

The script compiles the sources of the consumers (`scripts/consumers/CMakeLists.txt`: the C++ of `plugin-documentdetector` incl. QR code, of `plugin-tesseract` and of `plugin-mnn`) for each ABI, in Release and Debug, and keeps the OpenCV symbols they leave undefined. **Add a new consumer to `scripts/consumers/CMakeLists.txt`**, or pass objects built elsewhere with `EXTRA_OBJECTS="a.o libx.a"`. The lists differ by ABI width (`size_t` is mangled `m` or `j`), hence one file each.

### Why a visibility patch

The prebuilt archives are compiled with `-fvisibility=hidden`, so their symbols cannot be exported from a shared library, whatever the version script says. The build copies the archives and makes the symbols of `exports/<abi>.txt` visible with `llvm-objcopy --set-symbols-visibility` (LLVM 20+, `brew install llvm`; the NDK one is too old, `LLVM_DIR` or `-DOPENCV_OBJCOPY` to point to another). Calls into OpenCV from the consumers go through the PLT, which is the usual shared library cost.

### Development: SVE

Android emulators on Apple Silicon advertise SVE they cannot run, KleidiCV crashes (`hwcap_sve.cpp`). The override has to be in the library holding KleidiCV now: `scripts/build-android-aar.sh -PdisableSVE` builds `libnsopencv.so` with it (never for a release). `plugin-documentdetector` no longer has its own copy.

## iOS

`platforms/ios/opencv2.xcframework` is a symlink to `../../../opencv/ios/opencv2.xcframework` (static, so there is one copy in the app executable whoever uses it). The NativeScript CLI adds a framework once, by file name (`addFramework` in `ios-project-service.ts`), so a plugin that depends on `plugin-opencv` can simply drop its own `opencv2.xcframework` symlink (`plugin-documentdetector`, `plugin-tesseract` and `plugin-mnn` have none; checked on a fresh `ns build ios`: the project holds one `opencv2.xcframework` reference, the one of `plugin-opencv`). The app (or the plugin) must depend on `plugin-opencv`, else no plugin brings the framework. The CLI only adds a framework when the project is prepared from scratch: after removing a symlink build with a new `APP_BUILD_PATH` or `ns clean`, else Xcode complains about the missing XCFramework. Both are compiled into the app target, they find the headers through the framework search path.

## A future build from source

An OpenCV built by us (`-DBUILD_LIST=core,imgproc,photo`, no OpenMP: `-DWITH_OPENMP=OFF -DWITH_PTHREADS_PF=ON`, default symbol visibility for the API, `-fPIC` on every ABI) would remove:

- the `llvm-objcopy` visibility patch,
- `libomp.so` (OpenCV is the only OpenMP user of `libnsopencv.so`; Tesseract still needs it),
- the x86 limitation,
- and allow the export list to be the only trimming mechanism with a stock static build, or a plain shared build.
