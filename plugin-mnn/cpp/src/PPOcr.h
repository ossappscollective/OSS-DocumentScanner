#pragma once

#include <array>
#include <memory>
#include <opencv2/core.hpp>
#include <string>
#include <vector>

#include "MNNModel.h"

namespace ppocr {

struct Options {
    // the image is downscaled so that its longest side is at most this
    int detMaxSide = 960;
    // DB post-processing (PP-OCRv6 official values)
    float binThresh = 0.3f;
    float boxThresh = 0.6f;
    float unclipRatio = 1.5f;
    int minBoxSide = 3;
    int maxCandidates = 1000;
    // lines below this mean character probability are dropped
    float dropScore = 0.5f;
    int recHeight = 48;
    int recMaxWidth = 3200;
    // 0: the fastest cores of a big.LITTLE phone (see mnn::performanceCoreIds), else 4 threads
    int numThreads = 0;
    // when not empty: run on these cores, overrides numThreads
    std::vector<int> cpuCoreIds;
    bool fp16 = false;
    // turns a page lying on its side or upside down (no usable metadata) before recognizing it
    bool fixRotation = true;
};

struct Line {
    std::string text;
    float confidence = 0;
    // top-left, top-right, bottom-right, bottom-left in image pixels
    std::array<cv::Point2f, 4> quad;
    // bounding rect of the quad
    cv::Rect box;
};

struct Timings {
    double detMs = 0;
    double recMs = 0;
    int detectedBoxes = 0;
    // degrees clockwise applied to the input to read it upright: 0, 90, 180 or 270
    // (detMs then includes the orientation estimation and the second detection)
    int rotation = 0;
};

class Engine {
public:
    // `dictPath` has one character per line, the model charset is [blank] + lines + [space]
    Engine(const std::string &detPath, const std::string &recPath, const std::string &dictPath, const Options &options = {});

    bool ok() const { return error_.empty(); }
    const std::string &error() const { return error_; }

    // `rgb` is 8 bit, 3 channels, RGB. Lines are in reading order, their quads and boxes are in the
    // coordinates of `rgb` even when the page was turned (a quad then starts at the top left of the text).
    std::vector<Line> recognize(const cv::Mat &rgb, Timings *timings = nullptr);

private:
    std::vector<std::array<cv::Point2f, 4>> detect(const cv::Mat &rgb);
    // how the perspective crop of a line is turned before recognition, Auto turns tall crops by 90 degrees
    enum class CropTurn { Auto, None, Rotate180, Clockwise90, CounterClockwise90 };
    bool recognizeLine(const cv::Mat &rgb, const std::array<cv::Point2f, 4> &quad, CropTurn turn, std::string &text, float &confidence);
    int estimateRotation(const cv::Mat &rgb, const std::vector<std::array<cv::Point2f, 4>> &quads);

    Options options_;
    std::unique_ptr<mnn::Model> det_;
    std::unique_ptr<mnn::Model> rec_;
    std::vector<std::string> dict_;
    std::string error_;
};

} // namespace ppocr
