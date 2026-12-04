# For more information about using CMake with Android Studio, read the
# documentation: https://d.android.com/studio/projects/add-native-code.html

# Sets the minimum version of CMake required to build the native library.

cmake_minimum_required(VERSION 3.14)

set(TARGET document_detector)
set(SRC_DIR ./)
set(SRC_DIR2 ./src)

set(CMAKE_CXX_STANDARD 20)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_CXX_FLAGS "${CMAKE_CXX_FLAGS} -Wno-deprecated-anon-enum-enum-conversion")

include_directories(./include
                    ./src/include
                    )

# Creates and names a library, sets it as either STATIC
# or SHARED, and provides the relative paths to its source code.
# You can define multiple libraries, and CMake builds them for you.
# Gradle automatically packages shared libraries with your APK.

aux_source_directory(${SRC_DIR} DIR_LIB_SOURCE)
aux_source_directory(${SRC_DIR2} DIR_LIB_SOURCE2)

add_library(${TARGET} SHARED ${DIR_LIB_SOURCE} ${DIR_LIB_SOURCE2})

# OpenCV: libnsopencv.so and its headers, from plugin-opencv (prefab package of plugin_opencv.aar).
# Neither it nor libomp.so is packaged in this plugin's aar: the app gets them once from plugin-opencv.
find_package(opencv REQUIRED CONFIG)

# ZXing
if(DEFINED WITH_QRCODE)
    add_definitions(-DWITH_QRCODE)
    set(ZXING_SRC ./zxingcpp/core)
    set(ZXING_READERS ON)
    set(ZXING_WRITERS NEW)
    set(ZXING_USE_BUNDLED_ZINT ON)
    set(ZXING_EXPERIMENTAL_API ON)
    add_subdirectory(${ZXING_SRC} ZXing EXCLUDE_FROM_ALL)
    # size: -Os + thin LTO on ZXing only saves ~12% of its code
    target_compile_options(ZXing PRIVATE -Os -flto=thin)
    target_link_options(${TARGET} PRIVATE -flto=thin)
    target_link_libraries(${TARGET} ZXing::ZXing)
endif(DEFINED WITH_QRCODE)

target_link_libraries(${TARGET} opencv::nsopencv log jnigraphics z)

target_compile_options(${TARGET} PRIVATE
    -fvisibility=hidden -fvisibility-inlines-hidden
    -ffunction-sections -fdata-sections)
target_link_options(${TARGET} PRIVATE
    -Wl,--exclude-libs,ALL
    -Wl,--gc-sections
    -Wl,--icf=all)
