# JNI layer over plugin-mnn/cpp/src (PP-OCR on MNN), and Tesseract with the binaries of plugin-nativeprocessor (tess_jni.cpp, to benchmark it next to PP-OCR).
# MNN: prebuilt libMNN.so from scripts/fetch-mnn.sh android, headers from build/MNN-src (tag 3.6.2).
# OpenCV: opencv-mobile of the repo (opencv/android), core + imgproc only.
cmake_minimum_required(VERSION 3.22.1)
project(mnnocr CXX)

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)

get_filename_component(PLUGIN_DIR "${CMAKE_CURRENT_LIST_DIR}/../../../../.." REALPATH)
get_filename_component(REPO_DIR "${PLUGIN_DIR}/.." REALPATH)

set(MNN_INCLUDE_DIR "${PLUGIN_DIR}/build/MNN-src/include" CACHE PATH "MNN headers (directory holding MNN/Interpreter.hpp)")
file(GLOB MNN_ABI_DIR "${PLUGIN_DIR}/build/mnn/android/*/${ANDROID_ABI}")
set(OPENCV_DIR "${REPO_DIR}/opencv/android")

if(NOT EXISTS "${MNN_INCLUDE_DIR}/MNN/Interpreter.hpp")
    message(FATAL_ERROR "MNN headers not found in ${MNN_INCLUDE_DIR}, see demo-android/README.md")
endif()
if(NOT EXISTS "${MNN_ABI_DIR}/libMNN.so")
    message(FATAL_ERROR "libMNN.so not found for ${ANDROID_ABI}, run scripts/fetch-mnn.sh android")
endif()

add_library(MNN SHARED IMPORTED)
set_target_properties(MNN PROPERTIES IMPORTED_LOCATION "${MNN_ABI_DIR}/libMNN.so")

set(TESSERACT_DIR "${REPO_DIR}/tesseract/android")
link_directories("${OPENCV_DIR}/staticlibs/${ANDROID_ABI}" "${OPENCV_DIR}/3rdparty/libs/${ANDROID_ABI}" "${TESSERACT_DIR}/staticlibs/${ANDROID_ABI}")

add_library(mnnocr SHARED
    ppocr_jni.cpp
    tess_jni.cpp
    "${PLUGIN_DIR}/cpp/src/MNNModel.cpp"
    "${PLUGIN_DIR}/cpp/src/PPOcr.cpp")
target_include_directories(mnnocr PRIVATE "${PLUGIN_DIR}/cpp/src" "${MNN_INCLUDE_DIR}" "${OPENCV_DIR}/include" "${TESSERACT_DIR}/include")

if(ANDROID_ABI STREQUAL "arm64-v8a")
    target_link_libraries(mnnocr opencv_imgproc opencv_core kleidicv kleidicv_hal kleidicv_thread)
else()
    target_link_libraries(mnnocr opencv_imgproc opencv_core)
endif()
# the prebuilt OpenCV and Tesseract use OpenMP. One library for both engines: two libraries with a static OpenMP runtime in one process abort
# when the second loads ("OMP: Error #15"), the same would happen next to libdocument_detector.so
target_link_libraries(mnnocr MNN tesseract leptonica pngx jpeg log jnigraphics z -fopenmp -static-openmp)

# a debug APK would run the pipeline unoptimized
if(CMAKE_BUILD_TYPE STREQUAL "Debug")
    target_compile_options(mnnocr PRIVATE -O2)
endif()
target_compile_options(mnnocr PRIVATE -fvisibility=hidden -fvisibility-inlines-hidden -ffunction-sections -fdata-sections)
target_link_options(mnnocr PRIVATE -Wl,--exclude-libs,ALL -Wl,--gc-sections -Wl,--icf=all)
