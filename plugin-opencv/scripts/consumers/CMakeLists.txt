# Compiles (no link) the native code that uses OpenCV, to see which OpenCV symbols it references.
# Driven by scripts/gen-opencv-exports.sh, one configure per ABI and per optimization level.
#
# To add a consumer: add its sources and include directories below.
cmake_minimum_required(VERSION 3.22.1)
project(opencv_consumers CXX)

get_filename_component(PLUGIN_DIR "${CMAKE_CURRENT_LIST_DIR}/../.." REALPATH)
get_filename_component(REPO_DIR "${PLUGIN_DIR}/.." REALPATH)
set(DOCUMENTDETECTOR_CPP "${REPO_DIR}/plugin-documentdetector/platforms/android/cpp")
set(MNN_DIR "${REPO_DIR}/plugin-mnn")

file(GLOB DOCUMENTDETECTOR_SOURCES "${REPO_DIR}/cpp/src/*.cpp")
list(APPEND DOCUMENTDETECTOR_SOURCES "${DOCUMENTDETECTOR_CPP}/document_detector.cpp" "${DOCUMENTDETECTOR_CPP}/android_utils.cpp")
file(GLOB MNN_SOURCES "${MNN_DIR}/cpp/src/*.cpp")
list(APPEND MNN_SOURCES "${MNN_DIR}/src-native/android/mnn/src/main/cpp/mnn_jni.cpp")

add_library(documentdetector_objects OBJECT ${DOCUMENTDETECTOR_SOURCES})
target_compile_features(documentdetector_objects PRIVATE cxx_std_20)
target_compile_definitions(documentdetector_objects PRIVATE WITH_QRCODE)
target_compile_options(documentdetector_objects PRIVATE -Wno-deprecated-anon-enum-enum-conversion)
target_include_directories(documentdetector_objects PRIVATE
    "${REPO_DIR}/opencv/android/include"
    "${DOCUMENTDETECTOR_CPP}/include"
    "${REPO_DIR}/cpp/src/include"
    "${REPO_DIR}/zxingcpp/core/src")

add_library(mnn_objects OBJECT ${MNN_SOURCES})
target_compile_features(mnn_objects PRIVATE cxx_std_17)
target_include_directories(mnn_objects PRIVATE
    "${REPO_DIR}/opencv/android/include"
    "${MNN_DIR}/cpp/src"
    "${MNN_DIR}/build/MNN-src/include")

set(TESSERACT_DIR "${REPO_DIR}/plugin-tesseract")
add_library(tesseract_objects OBJECT
    "${TESSERACT_DIR}/cpp/src/DocumentOCR.cpp"
    "${TESSERACT_DIR}/platforms/android/cpp/tesseract_jni.cpp")
target_compile_features(tesseract_objects PRIVATE cxx_std_20)
target_compile_options(tesseract_objects PRIVATE -Wno-deprecated-anon-enum-enum-conversion)
target_include_directories(tesseract_objects PRIVATE
    "${REPO_DIR}/opencv/android/include"
    "${TESSERACT_DIR}/cpp/src"
    "${REPO_DIR}/cpp/src/include"
    "${REPO_DIR}/tesseract/android/include")

# zxing-cpp generates its Version.h, and brings its include directories (same options as plugin-documentdetector)
set(ZXING_READERS ON)
set(ZXING_WRITERS NEW)
set(ZXING_USE_BUNDLED_ZINT ON)
set(ZXING_EXPERIMENTAL_API ON)
add_subdirectory("${REPO_DIR}/zxingcpp/core" ZXing EXCLUDE_FROM_ALL)
target_link_libraries(documentdetector_objects PRIVATE ZXing::ZXing)
