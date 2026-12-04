# Host build of the PP-OCR pipeline, to check quality and speed on a Mac without a device.
#
#   scripts/fetch-mnn.sh macos
#   cmake -S cpp -B build/host -DMNN_FRAMEWORK_DIR=$PWD/build/mnn/macos/<release>/Dynamic
#   cmake --build build/host
#
# The Android and iOS demos compile the same src/ files, linking their own OpenCV and MNN.
cmake_minimum_required(VERSION 3.20)
project(ppocr_mnn CXX)

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)

set(MNN_FRAMEWORK_DIR "" CACHE PATH "directory holding MNN.framework (macOS release, Dynamic)")
if(NOT MNN_FRAMEWORK_DIR)
    message(FATAL_ERROR "set -DMNN_FRAMEWORK_DIR")
endif()

# the pipeline only needs core + imgproc, imgcodecs is for the command line
find_package(OpenCV REQUIRED COMPONENTS core imgproc imgcodecs)
if(OpenCV_VERSION VERSION_GREATER_EQUAL 5)
    find_package(OpenCV REQUIRED COMPONENTS core imgproc imgcodecs geometry)
endif()

add_library(ppocr STATIC src/MNNModel.cpp src/PPOcr.cpp src/PPOcrJson.cpp)
target_include_directories(ppocr PUBLIC src ${OpenCV_INCLUDE_DIRS})
target_compile_options(ppocr PUBLIC -F${MNN_FRAMEWORK_DIR})
target_link_libraries(ppocr PUBLIC ${OpenCV_LIBS} -F${MNN_FRAMEWORK_DIR} "-framework MNN" "-Wl,-rpath,${MNN_FRAMEWORK_DIR}")

add_executable(ppocr_cli cli/ocr_cli.cpp)
target_link_libraries(ppocr_cli PRIVATE ppocr)
