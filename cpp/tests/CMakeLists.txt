cmake_minimum_required(VERSION 3.14)
project(scanner_native_tests LANGUAGES CXX)

find_package(OpenCV REQUIRED COMPONENTS core imgproc imgcodecs photo)

add_executable(clean_color_test
    clean_color_test.cpp
    ../src/CleanColorTransform.cpp
    ../src/ColorSimplificationTransform.cpp
    ../src/DocumentDetector.cpp
    ../src/Utils.cpp
)
target_compile_features(clean_color_test PRIVATE cxx_std_20)
target_include_directories(clean_color_test PRIVATE ../src/include ${OpenCV_INCLUDE_DIRS})
target_link_libraries(clean_color_test PRIVATE ${OpenCV_LIBS})

enable_testing()
add_test(NAME clean_color COMMAND clean_color_test)

add_executable(scan_tools_test scan_tools_test.cpp)
target_compile_features(scan_tools_test PRIVATE cxx_std_20)
target_include_directories(scan_tools_test PRIVATE ../src/include ${OpenCV_INCLUDE_DIRS})
target_link_libraries(scan_tools_test PRIVATE ${OpenCV_LIBS})
add_test(NAME scan_tools COMMAND scan_tools_test)
