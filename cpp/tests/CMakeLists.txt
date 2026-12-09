cmake_minimum_required(VERSION 3.14)
project(scanner_native_tests LANGUAGES CXX)

find_package(OpenCV REQUIRED COMPONENTS core imgproc imgcodecs photo)

add_executable(clean_color_test
    clean_color_test.cpp
    ../src/CleanColorTransform.cpp
    ../src/ColorSimplificationTransform.cpp
    ../src/DocumentDetector.cpp
    ../src/Utils.cpp
    ../src/WhitePaperTransform.cpp
    ../src/WhitePaperTransform2.cpp
)
target_compile_features(clean_color_test PRIVATE cxx_std_20)
target_include_directories(clean_color_test PRIVATE ../src/include ${OpenCV_INCLUDE_DIRS})
target_link_libraries(clean_color_test PRIVATE ${OpenCV_LIBS})

enable_testing()
add_test(NAME clean_color COMMAND clean_color_test)
