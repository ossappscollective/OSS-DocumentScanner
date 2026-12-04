# libtesseract_ocr.so: DocumentOCR (src/DocumentOCR.cpp) + the JNI layer of com.akylas.tesseract.TesseractOcr,
# on the static Tesseract and Leptonica of tesseract/ (scripts/build-android-tesseract.sh), and the OpenCV of plugin-opencv.
cmake_minimum_required(VERSION 3.14)

set(TARGET tesseract_ocr)
set(TESSERACT_LIB_DIR tesseract/staticlibs/${ANDROID_ABI}/)

set(CMAKE_CXX_STANDARD 20)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_CXX_FLAGS "${CMAKE_CXX_FLAGS} -Wno-deprecated-anon-enum-enum-conversion")

if(NOT EXISTS "${CMAKE_CURRENT_LIST_DIR}/tesseract/VERSION")
    message(FATAL_ERROR "tesseract/ (build/tesseract/android of the plugin) not found, run plugin-tesseract/scripts/build-android-tesseract.sh")
endif()

include_directories(./src ./tesseract/include .)
link_directories(${TESSERACT_LIB_DIR})

add_library(${TARGET} SHARED tesseract_jni.cpp src/DocumentOCR.cpp)

# libnsopencv.so + OpenCV headers (prefab package of plugin_opencv.aar). Neither it nor libomp.so is packaged here:
# the app gets them once from plugin-opencv.
find_package(opencv REQUIRED CONFIG)

# the Tesseract of scripts/build-android-tesseract.sh has no legacy engine, see DocumentOCR.cpp
target_compile_definitions(${TARGET} PRIVATE TESSERACT_LSTM_ONLY)
# the static libraries are thin LTO bitcode
target_compile_options(${TARGET} PRIVATE -flto=thin)
target_link_libraries(${TARGET} opencv::nsopencv tesseract leptonica ndk_compat log jnigraphics)

# Tesseract built with OpenMP: -fopenmp without -static-openmp, the OpenMP runtime is the libomp.so of plugin-opencv
# (two static copies in one process abort at load)
file(STRINGS tesseract/VERSION TESSERACT_OPENMP REGEX "^openmp=on$")
if(TESSERACT_OPENMP)
    target_link_libraries(${TARGET} -fopenmp)
endif()

target_compile_options(${TARGET} PRIVATE
    -fvisibility=hidden -fvisibility-inlines-hidden
    -ffunction-sections -fdata-sections)
target_link_options(${TARGET} PRIVATE
    -flto=thin
    -Wl,--exclude-libs,ALL
    -Wl,--gc-sections
    -Wl,--icf=all)
