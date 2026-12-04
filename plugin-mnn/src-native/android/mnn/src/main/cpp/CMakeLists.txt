# JNI layer over plugin-mnn/cpp/src (PP-OCR on MNN), built by src-native/android (scripts/build-android-aar.sh).
# MNN: prebuilt libMNN.so from scripts/fetch-mnn.sh android, headers from build/MNN-src (tag 3.6.2).
# OpenCV: libnsopencv.so of plugin-opencv (prefab package opencv), core + imgproc only.
cmake_minimum_required(VERSION 3.22.1)
project(mnnocr CXX)

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)

get_filename_component(PLUGIN_DIR "${CMAKE_CURRENT_LIST_DIR}/../../../../../.." REALPATH)

set(MNN_INCLUDE_DIR "${PLUGIN_DIR}/build/MNN-src/include" CACHE PATH "MNN headers (directory holding MNN/Interpreter.hpp)")
file(GLOB MNN_ABI_DIR "${PLUGIN_DIR}/build/mnn/android/*/${ANDROID_ABI}")

if(NOT EXISTS "${MNN_INCLUDE_DIR}/MNN/Interpreter.hpp")
    message(FATAL_ERROR "MNN headers not found in ${MNN_INCLUDE_DIR}, run scripts/build-android-aar.sh")
endif()
if(NOT EXISTS "${MNN_ABI_DIR}/libMNN.so")
    message(FATAL_ERROR "libMNN.so not found for ${ANDROID_ABI}, run scripts/fetch-mnn.sh android")
endif()

add_library(MNN SHARED IMPORTED)
set_target_properties(MNN PROPERTIES IMPORTED_LOCATION "${MNN_ABI_DIR}/libMNN.so")

# libnsopencv.so + OpenCV headers (prefab package of plugin_opencv.aar). Not packaged here: the app gets it, and libomp.so, from plugin-opencv
find_package(opencv REQUIRED CONFIG)

add_library(mnnocr SHARED
    mnn_jni.cpp
    "${PLUGIN_DIR}/cpp/src/MNNModel.cpp"
    "${PLUGIN_DIR}/cpp/src/PPOcr.cpp"
    "${PLUGIN_DIR}/cpp/src/PPOcrJson.cpp")
target_include_directories(mnnocr PRIVATE "${PLUGIN_DIR}/cpp/src" "${MNN_INCLUDE_DIR}")
target_link_libraries(mnnocr opencv::nsopencv MNN log jnigraphics z)

target_compile_options(mnnocr PRIVATE -fvisibility=hidden -fvisibility-inlines-hidden -ffunction-sections -fdata-sections)
target_link_options(mnnocr PRIVATE -Wl,--exclude-libs,ALL -Wl,--gc-sections -Wl,--icf=all)
