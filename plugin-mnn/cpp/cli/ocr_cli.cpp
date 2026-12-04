// Host (macOS) command line for the PP-OCR pipeline: quality and speed checks without a device.
//
//   ppocr_cli --det det.mnn --rec rec.mnn --dict dict.txt [options] image...
//
// Prints one JSON object per image on stdout (JSON lines). Logs go to stderr.
#include <algorithm>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <iostream>
#include <opencv2/imgcodecs.hpp>
#include <opencv2/imgproc.hpp>
#include <string>
#include <vector>

#include "PPOcr.h"

namespace {

std::string escapeJson(const std::string &value) {
    std::string result;
    for (unsigned char character : value) {
        switch (character) {
        case '"': result += "\\\""; break;
        case '\\': result += "\\\\"; break;
        case '\n': result += "\\n"; break;
        case '\r': result += "\\r"; break;
        case '\t': result += "\\t"; break;
        default:
            if (character < 0x20) {
                char buffer[8];
                std::snprintf(buffer, sizeof(buffer), "\\u%04x", character);
                result += buffer;
            } else {
                result += static_cast<char>(character);
            }
        }
    }
    return result;
}

double median(std::vector<double> values) {
    std::sort(values.begin(), values.end());
    return values.empty() ? 0 : values[values.size() / 2];
}

void usage() {
    std::cerr << "usage: ppocr_cli --det det.mnn --rec rec.mnn --dict dict.txt [--max-side 960] [--threads 4] [--fp16] [--no-fix-rotation]\n"
                 "                 [--runs 1] [--viz dir] image...\n";
}

} // namespace

int main(int argc, char **argv) {
    std::string detPath, recPath, dictPath, vizDirectory;
    ppocr::Options options;
    int runs = 1;
    std::vector<std::string> images;
    for (int index = 1; index < argc; index++) {
        const std::string argument = argv[index];
        const bool hasValue = index + 1 < argc;
        if (argument == "--det" && hasValue) detPath = argv[++index];
        else if (argument == "--rec" && hasValue) recPath = argv[++index];
        else if (argument == "--dict" && hasValue) dictPath = argv[++index];
        else if (argument == "--max-side" && hasValue) options.detMaxSide = std::atoi(argv[++index]);
        else if (argument == "--threads" && hasValue) options.numThreads = std::atoi(argv[++index]);
        else if (argument == "--runs" && hasValue) runs = std::max(1, std::atoi(argv[++index]));
        else if (argument == "--viz" && hasValue) vizDirectory = argv[++index];
        else if (argument == "--fp16") options.fp16 = true;
        else if (argument == "--no-fix-rotation") options.fixRotation = false;
        else if (!argument.empty() && argument[0] == '-') { usage(); return 2; }
        else images.push_back(argument);
    }
    if (detPath.empty() || recPath.empty() || dictPath.empty() || images.empty()) {
        usage();
        return 2;
    }

    ppocr::Engine engine(detPath, recPath, dictPath, options);
    if (!engine.ok()) {
        std::cerr << "error: " << engine.error() << "\n";
        return 1;
    }

    for (const std::string &path : images) {
        const cv::Mat bgr = cv::imread(path, cv::IMREAD_COLOR);
        if (bgr.empty()) {
            std::cerr << "cannot read " << path << "\n";
            continue;
        }
        cv::Mat rgb;
        cv::cvtColor(bgr, rgb, cv::COLOR_BGR2RGB);

        std::vector<ppocr::Line> lines;
        std::vector<double> detTimes, recTimes;
        int detectedBoxes = 0;
        int rotation = 0;
        for (int run = 0; run < runs; run++) {
            ppocr::Timings timings;
            lines = engine.recognize(rgb, &timings);
            if (!engine.ok()) {
                std::cerr << "error: " << engine.error() << "\n";
                return 1;
            }
            detTimes.push_back(timings.detMs);
            recTimes.push_back(timings.recMs);
            detectedBoxes = timings.detectedBoxes;
            rotation = timings.rotation;
        }

        std::printf("{\"file\":\"%s\",\"imageWidth\":%d,\"imageHeight\":%d,\"detMs\":%.1f,\"recMs\":%.1f,\"detectedBoxes\":%d,\"rotation\":%d,\"lines\":[", escapeJson(path).c_str(), rgb.cols, rgb.rows,
                    median(detTimes), median(recTimes), detectedBoxes, rotation);
        for (size_t index = 0; index < lines.size(); index++) {
            const ppocr::Line &line = lines[index];
            std::printf("%s{\"text\":\"%s\",\"confidence\":%.3f,\"box\":{\"x\":%d,\"y\":%d,\"width\":%d,\"height\":%d},\"quad\":[", index ? "," : "", escapeJson(line.text).c_str(),
                        line.confidence, line.box.x, line.box.y, line.box.width, line.box.height);
            for (int corner = 0; corner < 4; corner++) {
                std::printf("%s[%.1f,%.1f]", corner ? "," : "", line.quad[corner].x, line.quad[corner].y);
            }
            std::printf("]}");
        }
        std::printf("]}\n");
        std::fflush(stdout);

        if (!vizDirectory.empty()) {
            cv::Mat overlay = bgr.clone();
            for (const ppocr::Line &line : lines) {
                std::vector<cv::Point> polygon;
                for (const cv::Point2f &point : line.quad) {
                    polygon.emplace_back(cv::Point(static_cast<int>(point.x), static_cast<int>(point.y)));
                }
                cv::polylines(overlay, polygon, true, cv::Scalar(0, 200, 0), std::max(2, bgr.cols / 600));
            }
            const size_t slash = path.find_last_of('/');
            cv::imwrite(vizDirectory + "/" + (slash == std::string::npos ? path : path.substr(slash + 1)) + ".viz.png", overlay);
        }
    }
    return 0;
}
