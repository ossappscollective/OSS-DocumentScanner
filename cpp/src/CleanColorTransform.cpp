#include "CleanColorTransform.h"

#include <jsoncons/json.hpp>
#include <algorithm>
#include <array>
#include <cmath>
#include <cstdint>
#include <new>
#include <unordered_map>
#include <vector>

namespace detector {
namespace {

template <typename T>
using Channels = std::array<T, 3>;
using RGB = Channels<double>;
using ByteRGB = Channels<uint8_t>;

struct Options {
    double white = 100;
    double tol = 11;
    double scale = 12;
    double exposure = 78;
    double color = 70;
    double ink = 24;
    double protect = 80;
    double consistency = 60;
};

Options readOptions(const std::string &json)
{
    Options options;
    if (json.empty()) {
        return options;
    }
    const auto parsed = jsoncons::json::parse(json);
    if (!parsed.is_object()) {
        return options;
    }
    const auto read = [&](const char *key, double &value, double lower = 0) {
        if (parsed.contains(key) && parsed.at(key).is_number()) {
            const double number = parsed.at(key).as<double>();
            if (std::isfinite(number)) {
                value = std::clamp(number, lower, 100.0);
            }
        }
    };
    read("white", options.white);
    read("tol", options.tol, 1);
    read("scale", options.scale, 4);
    read("exposure", options.exposure);
    read("color", options.color);
    read("ink", options.ink);
    read("protect", options.protect);
    read("consistency", options.consistency);
    return options;
}

template <typename T>
double luma(const Channels<T> &rgb)
{
    return .2126 * rgb[0] + .7152 * rgb[1] + .0722 * rgb[2];
}

int saturation(const ByteRGB &rgb)
{
    const auto [low, high] = std::minmax_element(rgb.begin(), rgb.end());
    return *high - *low;
}

double ease(double lo, double hi, double value)
{
    const double t = std::clamp((value - lo) / (hi - lo), 0.0, 1.0);
    return t * t * (3 - 2 * t);
}

double mix(double a, double b, double t)
{
    return a + (b - a) * t;
}

uint8_t roundByte(double value)
{
    return static_cast<uint8_t>(std::clamp(std::nearbyint(value), 0.0, 255.0));
}

struct Raster {
    cv::Mat &image;
    int channels;
    int red;
    bool hasAlpha;

    ByteRGB read(const uint8_t *pixel) const
    {
        if (channels == 1) {
            return {pixel[0], pixel[0], pixel[0]};
        }
        return {pixel[red], pixel[1], pixel[2 - red]};
    }

    bool opaque(const uint8_t *pixel) const
    {
        return !hasAlpha || pixel[3] == 255;
    }

    uint8_t *pixel(int x, int y) const
    {
        return image.ptr<uint8_t>(y) + static_cast<size_t>(x) * channels;
    }

    uint8_t *pixel(int index) const
    {
        return pixel(index % image.cols, index / image.cols);
    }

    void write(uint8_t *pixel, const RGB &rgb) const
    {
        if (channels == 1) {
            pixel[0] = roundByte(luma(rgb));
            return;
        }
        pixel[red] = roundByte(rgb[0]);
        pixel[1] = roundByte(rgb[1]);
        pixel[2 - red] = roundByte(rgb[2]);
    }
};

struct Sample {
    ByteRGB color;
    double light;
};

struct Cell {
    Channels<float> color{};
    float density = 0;
};

struct Interpolation {
    int index;
    int next;
    double fraction;
};

struct PaperField {
    int step;
    int cols;
    int rows;
    int whiteReference = 223;
    std::vector<Cell> cells;

    static Interpolation position(int p, int step, int extent, int count)
    {
        const int index = p / step;
        const int end = extent - 1 - index * step;
        return {index, std::min(index + 1, count - 1),
                end > 0 ? static_cast<double>(p % step) / std::min(step, end) : 0};
    }

    RGB colorAt(const Interpolation &x, const Interpolation &y) const
    {
        RGB color;
        for (int c = 0; c < 3; ++c) {
            color[c] = mix(mix(cells[y.index * cols + x.index].color[c], cells[y.index * cols + x.next].color[c], x.fraction),
                           mix(cells[y.next * cols + x.index].color[c], cells[y.next * cols + x.next].color[c], x.fraction), y.fraction);
        }
        return color;
    }

    double densityAt(const Interpolation &x, const Interpolation &y) const
    {
        return mix(mix(cells[y.index * cols + x.index].density, cells[y.index * cols + x.next].density, x.fraction),
                   mix(cells[y.next * cols + x.index].density, cells[y.next * cols + x.next].density, x.fraction), y.fraction);
    }
};

bool estimatePaper(const Raster &raster, PaperField &field)
{
    const int width = raster.image.cols;
    const int height = raster.image.rows;
    const int step = field.step;
    const int stride = std::max(1, std::min(width, height) / 420);
    std::array<size_t, 256> histogram{};
    size_t neutral = 0;
    for (int y = 0; y < height; y += stride) {
        for (int x = 0; x < width; x += stride) {
            const auto *pixel = raster.pixel(x, y);
            const auto rgb = raster.read(pixel);
            if (raster.opaque(pixel) && saturation(rgb) < 48) {
                ++histogram[std::lround(luma(rgb))];
                ++neutral;
            }
        }
    }
    if (neutral) {
        const size_t percentile = std::max(1L, std::lround(neutral * .18));
        size_t total = 0;
        for (int light = 255; light >= 0; --light) {
            total += histogram[light];
            if (total >= percentile) {
                field.whiteReference = light;
                break;
            }
        }
    }

    const double threshold = std::max(60.0, field.whiteReference * .45);
    const int hop = std::max(1, step / 15);
    std::vector<Sample> samples;
    std::vector<int> valid;
    std::vector<int> missing;
    for (int j = 0; j < field.rows; ++j) {
        for (int i = 0; i < field.cols; ++i) {
            const int index = j * field.cols + i;
            const int x0 = std::min(width - 1, i * step);
            const int y0 = std::min(height - 1, j * step);
            samples.clear();
            for (int y = std::max(0, y0 - step); y < std::min(height, y0 + step + 1); y += hop) {
                for (int x = std::max(0, x0 - step); x < std::min(width, x0 + step + 1); x += hop) {
                    const auto *pixel = raster.pixel(x, y);
                    const auto rgb = raster.read(pixel);
                    const double light = luma(rgb);
                    if (raster.opaque(pixel) && light >= threshold && saturation(rgb) <= std::min(49.0, 12 + light * .18)) {
                        samples.push_back({rgb, light});
                    }
                }
            }
            if (samples.size() < 8) {
                missing.push_back(index);
                continue;
            }
            std::stable_sort(samples.begin(), samples.end(), [](const Sample &a, const Sample &b) { return a.light < b.light; });
            const size_t first = samples.size() * .66;
            const size_t last = std::max(first + 1, static_cast<size_t>(std::ceil(samples.size() * .91)));
            if (samples[first].light < field.whiteReference * .64) {
                missing.push_back(index);
                continue;
            }
            valid.push_back(index);
            for (size_t k = first; k < last; ++k) {
                for (int c = 0; c < 3; ++c) {
                    field.cells[index].color[c] += static_cast<double>(samples[k].color[c]) / (last - first);
                }
            }
        }
    }
    if (valid.empty()) {
        return false;
    }
    for (int index : missing) {
        const int x = index % field.cols;
        const int y = index / field.cols;
        int closest = valid.front();
        int best = field.cols * field.cols + field.rows * field.rows;
        for (int other : valid) {
            const int dx = other % field.cols - x;
            const int dy = other / field.cols - y;
            const int distance = dx * dx + dy * dy;
            if (distance < best) {
                closest = other;
                best = distance;
            }
        }
        field.cells[index].color = field.cells[closest].color;
    }
    return true;
}

void estimateDensity(const Raster &raster, PaperField &field)
{
    const int step = field.step;
    const int hop = std::max(1, step / 12);
    const int width = raster.image.cols;
    const int height = raster.image.rows;
    for (int j = 0; j < field.rows; ++j) {
        for (int i = 0; i < field.cols; ++i) {
            auto &cell = field.cells[j * field.cols + i];
            const double background = std::max(1.0, luma(cell.color));
            const int x0 = std::min(width - 1, i * step);
            const int y0 = std::min(height - 1, j * step);
            double cost = 0;
            int count = 0;
            for (int y = std::max(0, static_cast<int>(y0 - step * .6)); y < std::min<double>(height, y0 + step * .6 + 1); y += hop) {
                for (int x = std::max(0, static_cast<int>(x0 - step * .6)); x < std::min<double>(width, x0 + step * .6 + 1); x += hop) {
                    const auto *pixel = raster.pixel(x, y);
                    if (raster.opaque(pixel)) {
                        const auto rgb = raster.read(pixel);
                        cost += std::max(ease(.10, .30, 1 - luma(rgb) / background), ease(13, 40, saturation(rgb)));
                        ++count;
                    }
                }
            }
            cell.density = ease(.21, .60, cost / std::max(1, count));
        }
    }
}

void cleanPaper(const Raster &raster, const PaperField &field, const Options &options, std::vector<uint8_t> &glyphs)
{
    const int width = raster.image.cols;
    const int height = raster.image.rows;
    const double white = options.white / 100;
    const double exposure = options.exposure / 100;
    const double color = options.color / 100;
    const double ink = options.ink / 100;
    const double protect = options.protect / 100;
    const double tol = options.tol / 100;
    const bool findGlyphs = !glyphs.empty();

    std::vector<Interpolation> columns;
    columns.reserve(width);
    for (int x = 0; x < width; ++x) {
        columns.push_back(PaperField::position(x, field.step, width, field.cols));
    }
    for (int y = 0; y < height; ++y) {
        const auto row = PaperField::position(y, field.step, height, field.rows);
        for (int x = 0; x < width; ++x) {
            auto *pixel = raster.pixel(x, y);
            if (!raster.opaque(pixel)) {
                continue;
            }
            const auto rgb = raster.read(pixel);
            const auto paperColor = field.colorAt(columns[x], row);
            const double bg = std::max(1.0, luma(paperColor));
            const double light = luma(rgb);
            const double ratio = light / bg;
            const double gap = std::max(0.0, 1 - ratio);
            const double chroma = std::max(std::abs((rgb[0] - rgb[1]) - (paperColor[0] - paperColor[1]) * ratio),
                                           std::abs((rgb[2] - rgb[1]) - (paperColor[2] - paperColor[1]) * ratio));
            // Density alone also covers adjacent paper. Gate it by this pixel's difference from paper.
            const double foreground = protect > 0 ? std::max(ease(.035, .12, gap), ease(5, 16, chroma)) : 0;
            const double density = foreground > 0 || findGlyphs ? field.densityAt(columns[x], row) : 0;
            const double protection = 1 - protect * density * foreground;
            if (findGlyphs && density < .88 && (gap > .10 || (gap > .035 && chroma > 15))) {
                glyphs[y * width + x] = gap > .17 || chroma > 24 ? 2 : 1;
            }

            const double paper = protection * (1 - ease(tol * .20, tol, gap)) * (1 - ease(5, 18, chroma));
            const double correction = protection * (.42 + .58 * paper);
            const double gain = 1 + exposure * correction * (std::clamp(field.whiteReference / bg, .82, 1.7) - 1);
            const double print = 1 - ink * .31 * protection * (1 - paper) * (1 - ease(12, 42, chroma)) * ease(.12, .65, gap);
            RGB result;
            for (int c = 0; c < 3; ++c) {
                const double corrected = (rgb[c] + color * correction * (bg - paperColor[c]) * ratio) * gain * print;
                result[c] = mix(corrected, 255, white * paper);
            }
            raster.write(pixel, result);
        }
    }
}

struct InkPart {
    double x;
    double y;
    int height;
    ByteRGB color;
    double light;
    size_t first;
    size_t last;
    bool used = false;
};

bool strokeInterior(const std::vector<uint8_t> &flags, int p, int x, int width)
{
    return x > 0 && x < width - 1 && p >= width && p < static_cast<int>(flags.size()) - width &&
           flags[p - 1] && flags[p + 1] && flags[p - width] && flags[p + width];
}

bool similarInk(const InkPart &a, const InkPart &b)
{
    if (std::abs(a.light - b.light) > 48) {
        return false;
    }
    const double au = a.color[0] - a.color[1];
    const double av = a.color[2] - a.color[1];
    const double bu = b.color[0] - b.color[1];
    const double bv = b.color[2] - b.color[1];
    const double ac = std::hypot(au, av);
    const double bc = std::hypot(bu, bv);
    const auto [low, high] = std::minmax(ac, bc);
    return high < 16 || (low > 9 && low / high > .54 && (au * bu + av * bv) / (ac * bc) > .95);
}

uint8_t median(std::vector<uint8_t> &values)
{
    const auto middle = values.begin() + values.size() / 2;
    std::nth_element(values.begin(), middle, values.end());
    return *middle;
}

bool findInkParts(const Raster &raster, std::vector<uint8_t> &flags,
                  std::vector<InkPart> &parts, std::vector<int> &pixels)
{
    const int width = raster.image.cols;
    const int height = raster.image.rows;
    const int shortEdge = std::min(width, height);
    const int maxHeight = std::max(18L, std::lround(shortEdge * .24));
    const int maxWidth = std::max(28L, std::lround(shortEdge * .28));
    const double maxArea = maxHeight * maxWidth * .6;
    constexpr size_t pixelBudget = 4 * 1024 * 1024;
    std::vector<int> queue;
    std::vector<Sample> cores, tones;
    std::vector<uint8_t> values;
    for (int i = 0; i < static_cast<int>(flags.size()); ++i) {
        if (flags[i] != 1 && flags[i] != 2) {
            continue;
        }
        queue.clear();
        queue.push_back(i);
        flags[i] |= 4;
        int left = width, right = 0, top = height, bottom = 0;
        for (size_t next = 0; next < queue.size(); ++next) {
            const int p = queue[next];
            const int x = p % width;
            const int y = p / width;
            left = std::min(left, x);
            right = std::max(right, x);
            top = std::min(top, y);
            bottom = std::max(bottom, y);
            for (int yy = std::max(0, y - 1); yy <= std::min(height - 1, y + 1); ++yy) {
                for (int xx = std::max(0, x - 1); xx <= std::min(width - 1, x + 1); ++xx) {
                    const int q = yy * width + xx;
                    if (flags[q] == 1 || flags[q] == 2) {
                        if (queue.size() == pixelBudget) {
                            return false;
                        }
                        flags[q] |= 4;
                        queue.push_back(q);
                    }
                }
            }
        }
        const int pw = right - left + 1;
        const int ph = bottom - top + 1;
        if (queue.size() < 5 || queue.size() > maxArea || ph < 4 || ph > maxHeight || pw > maxWidth ||
            pw > ph * 5 || ph > pw * 9 || (pw >= 4 && ph >= 4 && queue.size() > pw * ph * .88)) {
            continue;
        }

        cores.clear();
        tones.clear();
        const size_t stride = std::max<size_t>(1, queue.size() / 384);
        for (size_t j = 0; j < queue.size(); j += stride) {
            const int p = queue[j];
            if (!(flags[p] & 2)) {
                continue;
            }
            const auto rgb = raster.read(raster.pixel(p));
            const double light = luma(rgb);
            if (light > 228) {
                continue;
            }
            tones.push_back({rgb, light});
            if (strokeInterior(flags, p, p % width, width)) {
                cores.push_back({rgb, light});
            }
        }
        auto &samples = cores.size() >= 3 ? cores : tones;
        if (samples.size() < 2) {
            continue;
        }

        std::stable_sort(samples.begin(), samples.end(), [](const Sample &a, const Sample &b) { return a.light < b.light; });
        const size_t count = std::max<size_t>(2, std::ceil(samples.size() * .55));
        ByteRGB color;
        for (int c = 0; c < 3; ++c) {
            values.clear();
            for (size_t j = 0; j < count; ++j) {
                values.push_back(samples[j].color[c]);
            }
            color[c] = median(values);
        }
        if (parts.size() == 24000 || pixels.size() + queue.size() > pixelBudget) {
            return false;
        }
        const size_t first = pixels.size();
        pixels.insert(pixels.end(), queue.begin(), queue.end());
        parts.push_back({(left + right) * .5, (top + bottom) * .5, ph, color, luma(color), first, pixels.size()});
    }
    return true;
}

void consistentInk(const Raster &raster, std::vector<uint8_t> &flags, double strength)
{
    std::vector<InkPart> parts;
    std::vector<int> pixels;
    if (!findInkParts(raster, flags, parts, pixels) || parts.size() < 3) {
        return;
    }
    const int width = raster.image.cols;
    const int height = raster.image.rows;
    const int cellSize = std::max(16L, std::lround(std::min(width, height) * .035));
    const int gridCols = (width - 1) / cellSize + 1;
    const int gridRows = (height - 1) / cellSize + 1;
    std::unordered_map<int, std::vector<size_t>> grid;
    for (size_t i = 0; i < parts.size(); ++i) {
        const auto &part = parts[i];
        const int key = static_cast<int>(part.y / cellSize) * gridCols + static_cast<int>(part.x / cellSize);
        grid[key].push_back(i);
    }

    std::vector<size_t> group;
    std::vector<uint8_t> values;
    group.reserve(parts.size());
    values.reserve(parts.size());
    for (size_t index = 0; index < parts.size(); ++index) {
        auto &seed = parts[index];
        if (seed.used) {
            continue;
        }
        group.clear();
        group.push_back(index);
        seed.used = true;
        for (size_t i = 0; i < group.size(); ++i) {
            const auto &a = parts[group[i]];
            const int radius = std::max(9, a.height * 4);
            const int yEnd = std::min(gridRows - 1, static_cast<int>((a.y + a.height) / cellSize));
            const int xEnd = std::min(gridCols - 1, static_cast<int>((a.x + radius) / cellSize));
            for (int y = std::max(0, static_cast<int>((a.y - a.height) / cellSize)); y <= yEnd; ++y) {
                for (int x = std::max(0, static_cast<int>((a.x - radius) / cellSize)); x <= xEnd; ++x) {
                    const auto cell = grid.find(y * gridCols + x);
                    if (cell == grid.end()) {
                        continue;
                    }
                    for (size_t candidate : cell->second) {
                        auto &b = parts[candidate];
                        const int taller = std::max(a.height, b.height);
                        if (b.used || std::abs(a.x - b.x) > radius || std::abs(a.y - b.y) > taller * .57 ||
                            std::min(a.height, b.height) < taller * .45 || !similarInk(a, b) || !similarInk(seed, b)) {
                            continue;
                        }
                        b.used = true;
                        group.push_back(candidate);
                    }
                }
            }
        }
        if (group.size() < 3) {
            continue;
        }

        ByteRGB target;
        for (int c = 0; c < 3; ++c) {
            values.clear();
            for (size_t i : group) {
                values.push_back(parts[i].color[c]);
            }
            target[c] = median(values);
        }
        for (size_t i : group) {
            const auto &part = parts[i];
            for (size_t j = part.first; j < part.last; ++j) {
                const int p = pixels[j];
                auto *pixel = raster.pixel(p);
                const auto rgb = raster.read(pixel);
                const bool interior = strokeInterior(flags, p, p % width, width);
                const double ratio = (255 - luma(rgb)) / std::max(20.0, 255 - part.light);
                const double coverage = std::clamp(ratio, 0.0, 1.0);
                const double blend = interior ? strength : strength * .6 * ease(.28, .92, ratio);
                RGB result;
                for (int c = 0; c < 3; ++c) {
                    // Shift the inferred ink at a stroke edge, preserving its paper mixture.
                    const double tone = interior ? target[c] : rgb[c] + coverage * (target[c] - part.color[c]);
                    result[c] = mix(rgb[c], tone, blend);
                }
                raster.write(pixel, result);
            }
        }
    }
}

} // namespace

void cleanColorTransform(cv::Mat &image, const std::string &optionsJson, bool useRGB, CropColorLayout layout)
{
    const int channels = image.channels();
    if (image.empty() || image.dims != 2 || image.depth() != CV_8U || (channels != 1 && channels != 3 && channels != 4)) {
        return;
    }
    const auto options = readOptions(optionsJson);
    const bool rgbx = channels == 4 && layout == CropColorLayout::RGBX;
    const Raster raster{image, channels, useRGB || layout != CropColorLayout::Standalone ? 0 : 2, channels == 4 && !rgbx};
    const int shortEdge = std::min(image.cols, image.rows);
    const int longEdge = std::max(image.cols, image.rows);
    // Keep the grid bounded even for exceptionally narrow crops.
    const int step = std::max({12, static_cast<int>(std::lround(shortEdge * options.scale / 100)), (longEdge - 1) / 512 + 1});
    const int cols = (image.cols - 1 + step - 1) / step + 1;
    const int rows = (image.rows - 1 + step - 1) / step + 1;
    PaperField field{step, cols, rows, 223, std::vector<Cell>(cols * rows)};
    const bool foundPaper = estimatePaper(raster, field);
    if (rgbx) {
        // Core Graphics may leave the skipped byte undefined in an opaque RGBX crop.
        for (int y = 0; y < image.rows; ++y) {
            auto *pixel = raster.pixel(0, y);
            for (int x = 0; x < image.cols; ++x, pixel += 4) {
                pixel[3] = 255;
            }
        }
    }
    if (!foundPaper) {
        return;
    }

    constexpr size_t maxInkPixels = 24 * 1024 * 1024;
    std::vector<uint8_t> glyphs;
    if (options.consistency > 0 && image.total() <= maxInkPixels) {
        try {
            glyphs.resize(image.total());
        } catch (const std::bad_alloc &) {
            // Paper cleanup can still run when there is no room for ink analysis.
        }
    }
    if (options.protect > 0 || !glyphs.empty()) {
        estimateDensity(raster, field);
    }
    cleanPaper(raster, field, options, glyphs);
    if (!glyphs.empty()) {
        try {
            consistentInk(raster, glyphs, options.consistency / 100);
        } catch (const std::bad_alloc &) {
            // Ink analysis allocates its storage before modifying the raster.
        }
    }
}

} // namespace detector
