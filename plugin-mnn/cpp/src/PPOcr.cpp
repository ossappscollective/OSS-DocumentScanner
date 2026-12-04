#include "PPOcr.h"

#include <algorithm>
#include <chrono>
#include <cmath>
#include <fstream>
#include <string_view>
#include <opencv2/imgproc.hpp>
#if CV_VERSION_MAJOR >= 5
// OpenCV 5 moved minAreaRect, boundingRect and getPerspectiveTransform out of imgproc
#include <opencv2/geometry.hpp>
#endif

namespace ppocr {

namespace {

using Quad = std::array<cv::Point2f, 4>;
using Clock = std::chrono::steady_clock;

double elapsedMs(Clock::time_point start) {
    return std::chrono::duration<double, std::milli>(Clock::now() - start).count();
}

// top-left, top-right, bottom-right, bottom-left
Quad orderQuad(const cv::Point2f points[4]) {
    Quad quad;
    float minSum = 1e30f, maxSum = -1e30f, minDiff = 1e30f, maxDiff = -1e30f;
    for (int index = 0; index < 4; index++) {
        const float sum = points[index].x + points[index].y;
        const float diff = points[index].y - points[index].x;
        if (sum < minSum) { minSum = sum; quad[0] = points[index]; }
        if (sum > maxSum) { maxSum = sum; quad[2] = points[index]; }
        if (diff < minDiff) { minDiff = diff; quad[1] = points[index]; }
        if (diff > maxDiff) { maxDiff = diff; quad[3] = points[index]; }
    }
    return quad;
}

// mean probability inside the quad (PP-OCR "box_score_fast")
float quadScore(const cv::Mat &probability, const Quad &quad) {
    float minX = quad[0].x, maxX = quad[0].x, minY = quad[0].y, maxY = quad[0].y;
    for (const cv::Point2f &point : quad) {
        minX = std::min(minX, point.x);
        maxX = std::max(maxX, point.x);
        minY = std::min(minY, point.y);
        maxY = std::max(maxY, point.y);
    }
    cv::Rect area(static_cast<int>(std::floor(minX)), static_cast<int>(std::floor(minY)), static_cast<int>(std::ceil(maxX)) - static_cast<int>(std::floor(minX)) + 1,
                  static_cast<int>(std::ceil(maxY)) - static_cast<int>(std::floor(minY)) + 1);
    area &= cv::Rect(0, 0, probability.cols, probability.rows);
    if (area.empty()) {
        return 0;
    }
    cv::Mat mask = cv::Mat::zeros(area.size(), CV_8U);
    cv::Point points[4];
    for (int index = 0; index < 4; index++) {
        points[index] = cv::Point(static_cast<int>(quad[index].x) - area.x, static_cast<int>(quad[index].y) - area.y);
    }
    cv::fillConvexPoly(mask, points, 4, cv::Scalar(1));
    return static_cast<float>(cv::mean(probability(area), mask)[0]);
}

std::u32string decodeUtf8(const std::string &text) {
    std::u32string result;
    for (size_t index = 0; index < text.size();) {
        const unsigned char lead = static_cast<unsigned char>(text[index]);
        const int length = lead < 0x80 ? 1 : lead < 0xE0 ? 2 : lead < 0xF0 ? 3 : 4;
        char32_t value = length == 1 ? lead : lead & (0xFF >> (length + 1));
        for (int next = 1; next < length && index + next < text.size(); next++) {
            value = (value << 6) | (static_cast<unsigned char>(text[index + next]) & 0x3F);
        }
        result += value;
        index += length;
    }
    return result;
}

std::string encodeUtf8(const std::u32string &text) {
    std::string result;
    for (const char32_t value : text) {
        if (value < 0x80) {
            result += static_cast<char>(value);
        } else if (value < 0x800) {
            result += static_cast<char>(0xC0 | (value >> 6));
            result += static_cast<char>(0x80 | (value & 0x3F));
        } else if (value < 0x10000) {
            result += static_cast<char>(0xE0 | (value >> 12));
            result += static_cast<char>(0x80 | ((value >> 6) & 0x3F));
            result += static_cast<char>(0x80 | (value & 0x3F));
        } else {
            result += static_cast<char>(0xF0 | (value >> 18));
            result += static_cast<char>(0x80 | ((value >> 12) & 0x3F));
            result += static_cast<char>(0x80 | ((value >> 6) & 0x3F));
            result += static_cast<char>(0x80 | (value & 0x3F));
        }
    }
    return result;
}

bool isRtl(char32_t value) { return (value >= 0x0590 && value <= 0x08FF) || (value >= 0xFB1D && value <= 0xFDFF) || (value >= 0xFE70 && value <= 0xFEFF); }

// CTC reads a line from left to right, as drawn: a right-to-left line comes out reversed. Puts it back in logical order the way
// PaddleOCR does (pred_reverse): reverse the order of the characters, keeping runs of latin letters, digits and spaces as they are.
// Returns false (text untouched) when the line is not mostly right-to-left.
bool fixRtlLine(std::string &text) {
    const std::u32string input = decodeUtf8(text);
    size_t rtlCount = 0, otherCount = 0;
    for (const char32_t value : input) {
        if (isRtl(value)) {
            rtlCount++;
        } else if (value > 0x7F) {
            otherCount++;
        }
    }
    if (rtlCount == 0 || rtlCount < otherCount) {
        return false;
    }
    const auto isRun = [](char32_t value) { return (value >= 'a' && value <= 'z') || (value >= 'A' && value <= 'Z') || (value >= '0' && value <= '9') || std::u32string_view(U" :*./%+-").find(value) != std::u32string_view::npos; };
    std::vector<std::u32string> tokens;
    std::u32string run;
    for (const char32_t value : input) {
        if (isRun(value)) {
            run += value;
        } else {
            if (!run.empty()) {
                tokens.push_back(run);
                run.clear();
            }
            tokens.push_back(std::u32string(1, value));
        }
    }
    if (!run.empty()) {
        tokens.push_back(run);
    }
    std::u32string output;
    for (auto token = tokens.rbegin(); token != tokens.rend(); ++token) {
        output += *token;
    }
    text = encodeUtf8(output);
    return true;
}

// same row when the vertical distance is smaller than a fraction of the line height; `rightToLeft` reads a row from the right
void sortReadingOrder(std::vector<Line> &lines, bool rightToLeft) {
    if (lines.empty()) {
        return;
    }
    double totalHeight = 0;
    for (const Line &line : lines) {
        totalHeight += line.box.height;
    }
    const double tolerance = 0.4 * totalHeight / lines.size();
    std::sort(lines.begin(), lines.end(), [rightToLeft](const Line &first, const Line &second) {
        const int firstCenter = first.box.y + first.box.height / 2;
        const int secondCenter = second.box.y + second.box.height / 2;
        return firstCenter != secondCenter ? firstCenter < secondCenter : (rightToLeft ? first.box.x > second.box.x : first.box.x < second.box.x);
    });
    // bubble the lines of one row into reading order
    for (size_t pass = 0; pass < lines.size(); pass++) {
        bool swapped = false;
        for (size_t index = 0; index + 1 < lines.size(); index++) {
            const double distance = std::abs((lines[index + 1].box.y + lines[index + 1].box.height / 2.0) - (lines[index].box.y + lines[index].box.height / 2.0));
            if (distance < tolerance && (rightToLeft ? lines[index + 1].box.x > lines[index].box.x : lines[index + 1].box.x < lines[index].box.x)) {
                std::swap(lines[index], lines[index + 1]);
                swapped = true;
            }
        }
        if (!swapped) {
            break;
        }
    }
}

} // namespace

Engine::Engine(const std::string &detPath, const std::string &recPath, const std::string &dictPath, const Options &options) : options_(options) {
    std::ifstream dictFile(dictPath);
    if (!dictFile) {
        error_ = "cannot read dictionary " + dictPath;
        return;
    }
    std::string line;
    while (std::getline(dictFile, line)) {
        if (!line.empty() && line.back() == '\r') {
            line.pop_back();
        }
        dict_.push_back(line);
    }
    mnn::ModelConfig config;
    config.numThreads = options_.numThreads > 0 ? options_.numThreads : 4;
    config.cpuCoreIds = options_.cpuCoreIds;
    if (options_.numThreads == 0 && config.cpuCoreIds.empty()) {
        config.cpuCoreIds = mnn::performanceCoreIds();
    }
    config.fp16 = options_.fp16;
    det_ = std::make_unique<mnn::Model>(detPath, config);
    rec_ = std::make_unique<mnn::Model>(recPath, config);
    if (!det_->ok()) {
        error_ = det_->error();
    } else if (!rec_->ok()) {
        error_ = rec_->error();
    }
}

std::vector<Quad> Engine::detect(const cv::Mat &rgb) {
    const int width = rgb.cols;
    const int height = rgb.rows;
    const int longSide = std::max(width, height);
    const float scale = longSide > options_.detMaxSide ? static_cast<float>(options_.detMaxSide) / longSide : 1.f;
    const int resizedWidth = std::max(1, static_cast<int>(std::lround(width * scale)));
    const int resizedHeight = std::max(1, static_cast<int>(std::lround(height * scale)));
    // 32 aligned canvas, the padding stays 0 once normalized (black pixels would be about -2)
    const int paddedWidth = (resizedWidth + 31) / 32 * 32;
    const int paddedHeight = (resizedHeight + 31) / 32 * 32;

    cv::Mat resized;
    cv::resize(rgb, resized, cv::Size(resizedWidth, resizedHeight), 0, 0, scale < 1.f ? cv::INTER_AREA : cv::INTER_LINEAR);
    std::vector<float> input(static_cast<size_t>(3) * paddedHeight * paddedWidth, 0.f);
    const float mean[3] = {0.485f, 0.456f, 0.406f};
    const float deviation[3] = {0.229f, 0.224f, 0.225f};
    cv::Mat channels[3];
    cv::split(resized, channels);
    for (int channel = 0; channel < 3; channel++) {
        cv::Mat plane(resizedHeight, resizedWidth, CV_32F, input.data() + static_cast<size_t>(channel) * paddedHeight * paddedWidth, paddedWidth * sizeof(float));
        channels[channel].convertTo(plane, CV_32F, 1.0 / (255.0 * deviation[channel]), -mean[channel] / deviation[channel]);
    }

    std::vector<int> outputShape;
    std::vector<float> output = det_->run(input.data(), {1, 3, paddedHeight, paddedWidth}, outputShape);
    if (output.empty() || outputShape.size() < 2) {
        error_ = det_->error().empty() ? "empty detection output" : det_->error();
        return {};
    }
    const int outputHeight = outputShape[outputShape.size() - 2];
    const int outputWidth = outputShape[outputShape.size() - 1];
    cv::Mat probability(outputHeight, outputWidth, CV_32F, output.data());

    cv::Mat binary = probability > options_.binThresh;
    cv::dilate(binary, binary, cv::getStructuringElement(cv::MORPH_RECT, cv::Size(2, 2)));
    std::vector<std::vector<cv::Point>> contours;
    cv::findContours(binary, contours, cv::RETR_EXTERNAL, cv::CHAIN_APPROX_SIMPLE);

    // output space -> padded space -> original image
    const float toPaddedX = static_cast<float>(paddedWidth) / outputWidth;
    const float toPaddedY = static_cast<float>(paddedHeight) / outputHeight;
    const float toImageX = static_cast<float>(width) / resizedWidth;
    const float toImageY = static_cast<float>(height) / resizedHeight;

    std::vector<Quad> quads;
    const size_t count = std::min(contours.size(), static_cast<size_t>(options_.maxCandidates));
    for (size_t index = 0; index < count; index++) {
        if (contours[index].size() < 4) {
            continue;
        }
        const cv::RotatedRect rect = cv::minAreaRect(contours[index]);
        if (std::min(rect.size.width, rect.size.height) < options_.minBoxSide) {
            continue;
        }
        cv::Point2f corners[4];
        rect.points(corners);
        if (quadScore(probability, orderQuad(corners)) < options_.boxThresh) {
            continue;
        }
        // unclip: the DB map shrinks the text region, grow it back by area * ratio / perimeter
        const float area = rect.size.width * rect.size.height;
        const float perimeter = 2.f * (rect.size.width + rect.size.height);
        const float distance = perimeter > 0 ? area * options_.unclipRatio / perimeter : 0.f;
        const cv::RotatedRect grown(rect.center, cv::Size2f(rect.size.width + 2 * distance, rect.size.height + 2 * distance), rect.angle);
        if (std::min(grown.size.width, grown.size.height) < options_.minBoxSide + 2) {
            continue;
        }
        grown.points(corners);
        Quad quad = orderQuad(corners);
        for (cv::Point2f &point : quad) {
            point.x = std::clamp(point.x * toPaddedX * toImageX, 0.f, static_cast<float>(width));
            point.y = std::clamp(point.y * toPaddedY * toImageY, 0.f, static_cast<float>(height));
        }
        quads.push_back(quad);
    }
    return quads;
}

bool Engine::recognizeLine(const cv::Mat &rgb, const Quad &quad, CropTurn turn, std::string &text, float &confidence) {
    const float cropWidth = std::max(cv::norm(quad[0] - quad[1]), cv::norm(quad[3] - quad[2]));
    const float cropHeight = std::max(cv::norm(quad[0] - quad[3]), cv::norm(quad[1] - quad[2]));
    if (cropWidth < 1 || cropHeight < 1) {
        return false;
    }
    const cv::Point2f source[4] = {quad[0], quad[1], quad[2], quad[3]};
    const cv::Point2f target[4] = {{0, 0}, {cropWidth, 0}, {cropWidth, cropHeight}, {0, cropHeight}};
    cv::Mat crop;
    cv::warpPerspective(rgb, crop, cv::getPerspectiveTransform(source, target), cv::Size(std::lround(cropWidth), std::lround(cropHeight)), cv::INTER_CUBIC, cv::BORDER_REPLICATE);
    switch (turn) {
    case CropTurn::Auto:
        // a vertical box is a line of text turned by 90 degrees
        if (crop.rows >= crop.cols * 1.5) {
            cv::rotate(crop, crop, cv::ROTATE_90_COUNTERCLOCKWISE);
        }
        break;
    case CropTurn::Rotate180:
        cv::rotate(crop, crop, cv::ROTATE_180);
        break;
    case CropTurn::Clockwise90:
        cv::rotate(crop, crop, cv::ROTATE_90_CLOCKWISE);
        break;
    case CropTurn::CounterClockwise90:
        cv::rotate(crop, crop, cv::ROTATE_90_COUNTERCLOCKWISE);
        break;
    case CropTurn::None:
        break;
    }

    const int height = options_.recHeight;
    const int width = std::clamp(static_cast<int>(std::ceil(height * static_cast<float>(crop.cols) / crop.rows)), 16, options_.recMaxWidth);
    cv::Mat resized;
    cv::resize(crop, resized, cv::Size(width, height));
    std::vector<float> input(static_cast<size_t>(3) * height * width);
    cv::Mat channels[3];
    cv::split(resized, channels);
    for (int channel = 0; channel < 3; channel++) {
        cv::Mat plane(height, width, CV_32F, input.data() + static_cast<size_t>(channel) * height * width);
        channels[channel].convertTo(plane, CV_32F, 2.0 / 255.0, -1.0);
    }

    std::vector<int> outputShape;
    const std::vector<float> output = rec_->run(input.data(), {1, 3, height, width}, outputShape);
    if (output.empty() || outputShape.size() != 3) {
        error_ = rec_->error().empty() ? "empty recognition output" : rec_->error();
        return false;
    }
    const int steps = outputShape[1];
    const int classes = outputShape[2];
    if (classes != static_cast<int>(dict_.size()) + 2) {
        error_ = "dictionary has " + std::to_string(dict_.size()) + " entries but the model has " + std::to_string(classes) + " classes";
        return false;
    }

    // greedy CTC: [blank] + dictionary + [space]
    text.clear();
    float sum = 0;
    int kept = 0;
    int previous = 0;
    for (int step = 0; step < steps; step++) {
        const float *row = output.data() + static_cast<size_t>(step) * classes;
        const int best = static_cast<int>(std::max_element(row, row + classes) - row);
        if (best != 0 && best != previous) {
            text += best <= static_cast<int>(dict_.size()) ? dict_[best - 1] : " ";
            sum += row[best];
            kept++;
        }
        previous = best;
    }
    confidence = kept > 0 ? sum / kept : 0.f;
    return true;
}

// Page rotation from the recognition itself: the lines of an upright page read with a much higher
// confidence than the same lines turned. Only the largest boxes are tried.
int Engine::estimateRotation(const cv::Mat &rgb, const std::vector<Quad> &quads) {
    constexpr size_t sampleCount = 8;
    constexpr float minSide = 8.f;
    constexpr float requiredGain = 1.3f;
    std::vector<const Quad *> samples;
    int vertical = 0;
    for (const Quad &quad : quads) {
        const float width = static_cast<float>(cv::norm(quad[0] - quad[1]));
        const float height = static_cast<float>(cv::norm(quad[0] - quad[3]));
        if (std::min(width, height) < minSide) {
            continue;
        }
        vertical += height > width ? 1 : 0;
        samples.push_back(&quad);
    }
    if (samples.empty()) {
        return 0;
    }
    std::sort(samples.begin(), samples.end(), [](const Quad *first, const Quad *second) {
        return cv::contourArea(std::vector<cv::Point2f>(first->begin(), first->end())) > cv::contourArea(std::vector<cv::Point2f>(second->begin(), second->end()));
    });
    samples.resize(std::min(samples.size(), sampleCount));

    const bool onItsSide = vertical * 2 > static_cast<int>(quads.size());
    const CropTurn straight = onItsSide ? CropTurn::CounterClockwise90 : CropTurn::None;
    const CropTurn flipped = onItsSide ? CropTurn::Clockwise90 : CropTurn::Rotate180;
    float straightScore = 0;
    float flippedScore = 0;
    for (const Quad *quad : samples) {
        std::string text;
        float confidence = 0;
        if (recognizeLine(rgb, *quad, straight, text, confidence)) {
            straightScore += confidence * text.size();
        }
        if (recognizeLine(rgb, *quad, flipped, text, confidence)) {
            flippedScore += confidence * text.size();
        }
    }
    if (flippedScore <= straightScore * requiredGain) {
        return onItsSide ? 270 : 0;
    }
    return onItsSide ? 90 : 180;
}

std::vector<Line> Engine::recognize(const cv::Mat &rgb, Timings *timings) {
    std::vector<Line> lines;
    if (!ok() || rgb.empty() || rgb.type() != CV_8UC3) {
        return lines;
    }
    const Clock::time_point detStart = Clock::now();
    std::vector<Quad> quads = detect(rgb);
    int rotation = 0;
    cv::Mat upright;
    if (options_.fixRotation && !quads.empty()) {
        rotation = estimateRotation(rgb, quads);
        if (rotation != 0) {
            cv::rotate(rgb, upright, rotation == 90 ? cv::ROTATE_90_CLOCKWISE : rotation == 180 ? cv::ROTATE_180 : cv::ROTATE_90_COUNTERCLOCKWISE);
            quads = detect(upright);
        }
    }
    if (!ok()) {
        return {};
    }
    const cv::Mat &page = rotation == 0 ? rgb : upright;
    const double detMs = elapsedMs(detStart);

    const Clock::time_point recStart = Clock::now();
    size_t rtlLines = 0;
    for (const Quad &quad : quads) {
        Line line;
        if (!recognizeLine(page, quad, CropTurn::Auto, line.text, line.confidence)) {
            if (!ok()) {
                return {};
            }
            continue;
        }
        const bool blank = line.text.find_first_not_of(' ') == std::string::npos;
        if (blank || line.confidence < options_.dropScore) {
            continue;
        }
        if (fixRtlLine(line.text)) {
            rtlLines++;
        }
        line.quad = quad;
        line.box = cv::boundingRect(std::vector<cv::Point2f>(quad.begin(), quad.end()));
        lines.push_back(std::move(line));
    }
    // read in the upright page, then back to the coordinates of the input
    sortReadingOrder(lines, rtlLines * 2 > lines.size());
    for (Line &line : lines) {
        for (cv::Point2f &point : line.quad) {
            switch (rotation) {
            case 90: point = cv::Point2f(point.y, rgb.rows - point.x); break;
            case 180: point = cv::Point2f(rgb.cols - point.x, rgb.rows - point.y); break;
            case 270: point = cv::Point2f(rgb.cols - point.y, point.x); break;
            default: break;
            }
        }
        line.box = cv::boundingRect(std::vector<cv::Point2f>(line.quad.begin(), line.quad.end()));
    }
    if (timings) {
        timings->detMs = detMs;
        timings->recMs = elapsedMs(recStart);
        timings->detectedBoxes = static_cast<int>(quads.size());
        timings->rotation = rotation;
    }
    return lines;
}

} // namespace ppocr
