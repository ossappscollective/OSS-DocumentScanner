#pragma once

#include <string>
#include <vector>

#include "PPOcr.h"

namespace ppocr {

// {"imageWidth","imageHeight","detMs","recMs","detectedBoxes","rotation","lines":[{"text","confidence","quad":[[x,y]x4],"box":{x,y,width,height}}]}
// Shared by the Android and iOS bindings: the JS side only parses this string.
std::string toJson(const std::vector<Line> &lines, const Timings &timings, int imageWidth, int imageHeight);

} // namespace ppocr
