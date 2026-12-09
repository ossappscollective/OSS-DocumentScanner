#ifndef CLEAN_COLOR_TRANSFORM_H
#define CLEAN_COLOR_TRANSFORM_H

#include <opencv2/core.hpp>
#include <string>

namespace detector {

// Crop bridges emit RGB(A/X). Standalone callers specify RGB or BGR order.
enum class CropColorLayout { Standalone, RGBA, RGBX };

void cleanColorTransform(cv::Mat &image, const std::string &optionsJson, bool useRGB, CropColorLayout layout);

}

#endif
