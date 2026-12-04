#include "PPOcrJson.h"

#include <cstdio>

namespace ppocr {

namespace {

void appendString(std::string &out, const std::string &value) {
    out += '"';
    for (const unsigned char character : value) {
        switch (character) {
        case '"': out += "\\\""; break;
        case '\\': out += "\\\\"; break;
        case '\n': out += "\\n"; break;
        case '\r': out += "\\r"; break;
        case '\t': out += "\\t"; break;
        default:
            if (character < 0x20) {
                char escaped[8];
                snprintf(escaped, sizeof(escaped), "\\u%04x", character);
                out += escaped;
            } else {
                out += static_cast<char>(character);
            }
        }
    }
    out += '"';
}

void appendNumber(std::string &out, double value) {
    char buffer[32];
    snprintf(buffer, sizeof(buffer), "%.4g", value);
    out += buffer;
}

} // namespace

std::string toJson(const std::vector<Line> &lines, const Timings &timings, int imageWidth, int imageHeight) {
    std::string out;
    out.reserve(256 + lines.size() * 192);
    out += "{\"imageWidth\":" + std::to_string(imageWidth);
    out += ",\"imageHeight\":" + std::to_string(imageHeight);
    out += ",\"detMs\":";
    appendNumber(out, timings.detMs);
    out += ",\"recMs\":";
    appendNumber(out, timings.recMs);
    out += ",\"detectedBoxes\":" + std::to_string(timings.detectedBoxes);
    out += ",\"rotation\":" + std::to_string(timings.rotation);
    out += ",\"lines\":[";
    for (size_t index = 0; index < lines.size(); index++) {
        const Line &line = lines[index];
        if (index) {
            out += ',';
        }
        out += "{\"text\":";
        appendString(out, line.text);
        out += ",\"confidence\":";
        appendNumber(out, line.confidence);
        out += ",\"quad\":[";
        for (size_t corner = 0; corner < 4; corner++) {
            if (corner) {
                out += ',';
            }
            out += '[';
            // pixel coordinates: one decimal is plenty
            char point[48];
            snprintf(point, sizeof(point), "%.1f,%.1f", line.quad[corner].x, line.quad[corner].y);
            out += point;
            out += ']';
        }
        out += "],\"box\":{\"x\":" + std::to_string(line.box.x);
        out += ",\"y\":" + std::to_string(line.box.y);
        out += ",\"width\":" + std::to_string(line.box.width);
        out += ",\"height\":" + std::to_string(line.box.height) + "}}";
    }
    out += "]}";
    return out;
}

} // namespace ppocr
