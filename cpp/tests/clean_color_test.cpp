#include "DocumentDetector.h"

#include <algorithm>
#include <filesystem>
#include <fstream>
#include <iostream>
#include <stdexcept>

using detector::CropColorLayout;
using detector::DocumentDetector;

namespace {

using Pixel = cv::Vec4b;
const Pixel white{255, 255, 255, 255};

void check(bool condition, const char *description)
{
    if (!condition) {
        throw std::runtime_error(description);
    }
}

Pixel get(const cv::Mat &image, int x, int y)
{
    return image.at<Pixel>(y, x);
}

void fill(cv::Mat &image, int x, int y, int width, int height, Pixel color)
{
    image(cv::Rect(x, y, width, height)).setTo(color);
}

bool equal(const cv::Mat &a, const cv::Mat &b)
{
    return a.size() == b.size() && a.type() == b.type() && cv::norm(a, b, cv::NORM_INF) == 0;
}

cv::Mat processed(const cv::Mat &image, const std::string &transforms = "whitepaper",
                  CropColorLayout layout = CropColorLayout::RGBA)
{
    auto out = image.clone();
    DocumentDetector::applyTransforms(out, transforms, false, layout);
    return out;
}

void writeFixture(const std::filesystem::path &directory, const std::string &name,
                  const cv::Mat &input, const cv::Mat &output, const std::string &options = "{}")
{
    if (directory.empty()) {
        return;
    }
    const auto write = [&](const std::string &suffix, const cv::Mat &image) {
        std::ofstream file(directory / (name + suffix), std::ios::binary);
        check(image.isContinuous(), "fixture raster must be contiguous");
        file.write(reinterpret_cast<const char *>(image.data), image.total() * image.elemSize());
        check(file.good(), "write fixture");
    };
    write(".input.rgba", input);
    write(".output.rgba", output);
    std::ofstream metadata(directory / (name + ".json"));
    metadata << "{\"width\":" << input.cols << ",\"height\":" << input.rows << ",\"options\":" << options << "}\n";
    check(metadata.good(), "write fixture metadata");
}

void uniformPaper(const std::filesystem::path &directory)
{
    cv::Mat input(170, 120, CV_8UC4, cv::Scalar(220, 213, 205, 255));
    fill(input, 40, 35, 40, 55, {65, 97, 170, 255});
    const auto result = processed(input);
    check(get(result, 0, 0) == white, "uniform paper whitens");
    const auto swatch = get(result, 50, 50);
    check(swatch[2] - swatch[0] > 80, "color swatch remains blue");
    writeFixture(directory, "uniform", input, result);

    const std::string zero = R"({"white":0,"exposure":0,"color":0,"ink":0,"consistency":0})";
    const auto off = processed(input, "whitepaper_" + zero);
    check(equal(off, input), "zero strengths preserve input");
    writeFixture(directory, "zero", input, off, zero);

    const std::string defaults = R"({"white":100,"tol":11,"scale":12,"exposure":78,"color":70,"ink":24,"protect":80,"consistency":60})";
    check(equal(result, processed(input, "whitepaper_" + defaults)), "bare identifier applies reference defaults");
    check(equal(result, processed(input, R"(whitepaper_{"white":200,"exposure":"0","color":null})")), "numeric bounds and invalid field defaults");
    check(equal(input, processed(input, "whitepaper_{broken")), "malformed JSON leaves pixels intact");
    check(equal(input, processed(input, "whitepaperx")), "identifier is exact");

    cv::Mat bgr, rgb, nativeBgRA;
    cv::cvtColor(input, bgr, cv::COLOR_RGBA2BGR);
    cv::cvtColor(input, rgb, cv::COLOR_RGBA2RGB);
    cv::cvtColor(input, nativeBgRA, cv::COLOR_RGBA2BGRA);
    cv::Mat expectedRGB;
    cv::cvtColor(result, expectedRGB, cv::COLOR_RGBA2RGB);
    DocumentDetector::applyTransforms(bgr, "whitepaper");
    cv::cvtColor(bgr, bgr, cv::COLOR_BGR2RGB);
    check(equal(expectedRGB, bgr), "standalone BGR channel order");
    cv::Mat rgbNative = rgb.clone();
    DocumentDetector::applyTransforms(rgb, "whitepaper", true);
    check(equal(expectedRGB, rgb), "standalone RGB channel order");
    DocumentDetector::applyTransforms(rgbNative, "whitepaper", false, CropColorLayout::RGBA);
    check(equal(expectedRGB, rgbNative), "mobile RGB after a three-channel transform");
    DocumentDetector::applyTransforms(nativeBgRA, "whitepaper");
    cv::cvtColor(nativeBgRA, nativeBgRA, cv::COLOR_BGRA2RGBA);
    check(equal(result, nativeBgRA), "standalone BGRA channel order");

    cv::Mat threeChannel;
    cv::cvtColor(input, threeChannel, cv::COLOR_RGBA2RGB);
    const auto cleaned = processed(threeChannel);
    check(equal(cleaned, processed(threeChannel, "whitepaper_{broken|whitepaper")), "malformed options do not block later transforms");
    auto enhancedAfter = cleaned.clone();
    cv::detailEnhance(enhancedAfter, enhancedAfter, 10, 0.15);
    check(equal(enhancedAfter, processed(threeChannel, "whitepaper|enhance")), "transforms retain order");
    check(!equal(enhancedAfter, processed(threeChannel, "enhance|whitepaper")), "order changes the result");
    check(equal(threeChannel, processed(threeChannel, "whitepaper2")), "the removed whitepaper2 id is ignored");

    cv::Mat padded(172, 124, CV_8UC4, cv::Scalar(1, 2, 3, 4));
    auto roi = padded(cv::Rect(2, 1, input.cols, input.rows));
    input.copyTo(roi);
    DocumentDetector::applyTransforms(roi, "whitepaper", false, CropColorLayout::RGBA);
    check(equal(result, roi), "non-contiguous raster");
    check(get(padded, 1, 1) == Pixel(1, 2, 3, 4), "stride padding untouched");

    auto alpha = input.clone();
    fill(alpha, 0, 0, 1, 1, {77, 65, 50, 127});
    check(get(processed(alpha), 0, 0) == Pixel(77, 65, 50, 127), "translucent pixel preserved");
    auto rgbx = input.clone();
    cv::insertChannel(cv::Mat(input.size(), CV_8UC1, cv::Scalar(0)), rgbx, 3);
    check(equal(processed(rgbx, "whitepaper", CropColorLayout::RGBX), result), "opaque iOS RGBX ignores padding byte");
    cv::Mat gray(input.size(), CV_8UC1, cv::Scalar(211));
    const auto cleanedGray = processed(gray);
    check(cleanedGray.type() == CV_8UC1 && cleanedGray.at<uint8_t>(0, 0) == 255, "grayscale stays grayscale");
    cv::Mat noPaper(input.size(), CV_8UC4, cv::Scalar(65, 97, 170, 255));
    check(equal(processed(noPaper), noPaper), "absent paper evidence leaves image intact");
}

void photoProtection(const std::filesystem::path &directory)
{
    cv::Mat input(300, 300, CV_8UC4, cv::Scalar(238, 232, 224, 255));
    fill(input, 30, 40, 100, 100, {110, 72, 81, 255});
    fill(input, 118, 86, 5, 5, {212, 204, 198, 255});
    fill(input, 170, 170, 45, 11, {29, 35, 32, 255});
    fill(input, 186, 170, 12, 60, {29, 35, 32, 255});
    const std::string on = R"({"scale":4,"tol":20,"protect":89,"color":68,"ink":100,"consistency":0})";
    const std::string off = R"({"scale":4,"tol":20,"protect":0,"color":68,"ink":100,"consistency":0})";
    const auto protectedImage = processed(input, "whitepaper_" + on);
    const auto unprotectedImage = processed(input, "whitepaper_" + off);
    for (const cv::Point p : {cv::Point(130, 80), {131, 101}, {133, 102}, {181, 181}, {185, 197}, {198, 206}}) {
        check(get(protectedImage, p.x, p.y) == white, "density cannot darken paper next to photo or large text");
        check(get(unprotectedImage, p.x, p.y) == white, "paper is white with protection disabled");
    }
    check(get(protectedImage, 120, 88)[1] + 5 < get(unprotectedImage, 120, 88)[1], "protection shields pale photo detail");
    check(get(protectedImage, 188, 199)[1] < 50, "large text remains dark");
    writeFixture(directory, "photo-protection", input, protectedImage, on);
    writeFixture(directory, "photo-unprotected", input, unprotectedImage, off);
}

void mixedInk(const std::filesystem::path &directory)
{
    cv::Mat input(300, 300, CV_8UC4, cv::Scalar(249, 248, 247, 255));
    const auto letter = [&](int x, Pixel color) {
        Pixel edge = color;
        for (int c = 0; c < 3; ++c) {
            edge[c] = std::lround(color[c] * .48 + 249 * .52);
        }
        fill(input, x - 1, 42, 1, 18, edge);
        fill(input, x, 42, 3, 18, color);
        fill(input, x + 10, 42, 3, 18, color);
        fill(input, x + 3, 49, 7, 3, color);
    };
    letter(28, {202, 94, 49, 255});
    letter(48, {213, 110, 66, 255});
    letter(68, {221, 125, 83, 255});
    letter(88, {209, 106, 65, 255});
    letter(112, {45, 89, 167, 255});
    letter(132, {56, 102, 180, 255});
    letter(152, {53, 99, 178, 255});
    letter(175, {90, 35, 131, 255});
    fill(input, 50, 120, 140, 104, {43, 143, 150, 255});
    fill(input, 68, 139, 77, 53, {200, 190, 153, 255});

    const auto defaults = processed(input);
    check(!equal(defaults, processed(input, R"(whitepaper_{"consistency":0})")), "bare transform enables ink consistency");
    writeFixture(directory, "ink-defaults", input, defaults);

    const std::string off = R"({"ink":0,"color":0,"exposure":0,"consistency":0})";
    const std::string on = R"({"ink":0,"color":0,"exposure":0,"consistency":75})";
    const auto before = processed(input, "whitepaper_" + off);
    const auto after = processed(input, "whitepaper_" + on);
    const auto range = [](const cv::Mat &image) {
        const auto [low, high] = std::minmax({get(image, 29, 49)[1], get(image, 49, 49)[1], get(image, 69, 49)[1], get(image, 89, 49)[1]});
        return high - low;
    };
    check(range(after) < range(before) * .5, "nearby orange strokes converge");
    check(get(after, 113, 49)[2] - get(after, 113, 49)[0] > 85, "blue ink stays distinct");
    check(get(after, 176, 49) == get(before, 176, 49), "isolated purple accent is unchanged");
    check(get(after, 95, 154) == get(before, 95, 154), "large image patch is unchanged");
    check(get(after, 27, 49)[1] > get(after, 29, 49)[1] + 30, "antialiased edge stays lighter than its stroke");
    check(get(after, 15, 15) == get(before, 15, 15) && get(after, 15, 15) == white, "ink cleanup preserves paper");
    std::cout << "Orange stroke green-channel range " << range(before) << " -> " << range(after) << '\n';
    writeFixture(directory, "ink-off", input, before, off);
    writeFixture(directory, "ink-on", input, after, on);
}

void warmLighting(const std::filesystem::path &directory)
{
    cv::Mat input(315, 223, CV_8UC4);
    for (int y = 0; y < input.rows; ++y) {
        for (int x = 0; x < input.cols; ++x) {
            const int light = 175 + x / 5 + y / 12;
            input.at<Pixel>(y, x) = Pixel(light + 13, light + 7, light - 4, 255);
        }
    }
    fill(input, 60, 130, 64, 4, {166, 160, 153, 255});
    fill(input, 60, 143, 54, 4, {174, 123, 108, 255});

    // Keep decode, crop and save identical for before and after.
    cv::Mat encodedInput;
    std::vector<uint8_t> png;
    cv::cvtColor(input, encodedInput, cv::COLOR_RGBA2BGRA);
    check(cv::imencode(".png", encodedInput, png), "encode synthetic page");
    cv::Mat decoded;
    cv::cvtColor(cv::imdecode(png, cv::IMREAD_UNCHANGED), decoded, cv::COLOR_BGRA2RGBA);
    const std::vector<cv::Point2f> from{{7, 10}, {214, 8}, {8, 299}, {217, 306}};
    const std::vector<cv::Point2f> to{{0, 0}, {205, 0}, {0, 290}, {205, 290}};
    cv::Mat cropped;
    cv::warpPerspective(decoded, cropped, cv::getPerspectiveTransform(from, to), {205, 290});
    const auto result = processed(cropped);
    const auto gray = get(result, 75, 122);
    const auto color = get(result, 75, 135);
    check(get(result, 18, 30)[1] >= 249 && get(result, 170, 250)[1] >= 249, "warm shaded and bright paper clean up");
    check(gray[1] < 205, "pale gray print stays distinct");
    check(color[0] - color[1] > 40, "pale colored print retains chroma");

    cv::Mat saved;
    cv::cvtColor(result, saved, cv::COLOR_RGBA2BGRA);
    check(cv::imencode(".png", saved, png), "encode transformed crop");
    cv::Mat reopened;
    cv::cvtColor(cv::imdecode(png, cv::IMREAD_UNCHANGED), reopened, cv::COLOR_BGRA2RGBA);
    check(equal(result, reopened) && !equal(cropped, reopened), "processed crop survives saving and decoding");
    std::cout << "Warm crop shaded paper green " << int(get(cropped, 18, 30)[1])
              << " -> " << int(get(reopened, 18, 30)[1]) << '\n';
    writeFixture(directory, "warm-crop", cropped, reopened);
}

} // namespace

int main(int argc, char **argv)
{
    try {
        cv::Mat spread(480,640,CV_8UC4,cv::Scalar::all(240));
        cv::line(spread,{260,0},{320,479},cv::Scalar::all(80),12);
        cv::Mat plain(480,640,CV_8UC4,cv::Scalar::all(240));
        DocumentDetector single(plain,320,0,2.);
        single.updateOptions(R"({"splitBook":true,"borderSize":0})");
        check(single.scanPoint().empty(), "no automatic split without a spine");
        DocumentDetector book(spread,320,0,2.);
        book.updateOptions(R"({"splitBook":true})");
        auto pages=book.scanPoint();
        check(pages.size()==2, "detect two pages");
        check(std::abs(pages[0][1].x-520)<18 && std::abs(pages[1][3].x-640)<18, "scaled gutter");
        check(pages[1][2]==cv::Point(1280,960), "remove padding from book coordinates");
        const std::filesystem::path directory = argc > 1 ? argv[1] : "";
        if (!directory.empty()) {
            std::filesystem::create_directories(directory);
        }
        cv::Mat scan(240, 320, CV_8UC4, cv::Scalar(165,165,165,255));
        const auto original = scan.clone();
        DocumentDetector::applyTransforms(scan, "bookcurve|bookspine|deshadow|cleanpaper|tablegrid|fingerfix|smartzoom", false, CropColorLayout::RGBA);
        check(scan.size() == original.size() && scan.type() == original.type(), "preserve native destination format");
        check(scan.at<Pixel>(40, 40)[0] > 220, "page transforms dispatched on RGBA");
        for (const auto* chain : {"color|deshadow", "smartzoom|enhance|cleanpaper", "whitepaper|color|fingerfix"}) {
            cv::Mat mixed(100, 180, CV_8UC4, cv::Scalar(210, 75, 30, 255));
            mixed.at<Pixel>(10, 10)[3] = 120;
            DocumentDetector::applyTransforms(mixed, chain, false, CropColorLayout::RGBA);
            check(mixed.type() == CV_8UC4, "mixed page filters must keep RGBA");
            check(mixed.at<Pixel>(10,10)[3] == 120, "mixed page filters must preserve alpha");
            const auto sample = mixed.at<Pixel>(40,40);
            check(sample[0] > sample[2], "mixed page filters must preserve RGB order");
        }
        // Test both orders of all ten filters, including the three existing tools.
        const std::vector<std::string> filters = {"whitepaper", "enhance", "color", "bookcurve", "bookspine",
                                                  "deshadow", "cleanpaper", "tablegrid", "fingerfix", "smartzoom"};
        for (const auto& first : filters) {
            for (const auto& second : filters) {
                if (first == second) continue;
                cv::Mat pair(96, 128, CV_8UC4, cv::Scalar(201, 174, 155, 213));
                cv::line(pair, {64,0}, {64,95}, cv::Scalar(90,80,60,213), 3);
                DocumentDetector::applyTransforms(pair, first + "|" + second, false, CropColorLayout::RGBA);
                check(pair.type() == CV_8UC4 && pair.size() == cv::Size(128,96), "filter pair changed crop layout");
                cv::Mat alpha;
                cv::extractChannel(pair, alpha, 3);
                check(cv::countNonZero(alpha != 213) == 0, "filter pair changed constant alpha");
            }
        }
        cv::Mat opaque(80, 100, CV_8UC4, cv::Scalar(150,150,150,0));
        DocumentDetector::applyTransforms(opaque, "cleanpaper", false, CropColorLayout::RGBX);
        check(opaque.at<Pixel>(20,20)[3] == 255, "opaque crop must remain visible");
        uniformPaper(directory);
        photoProtection(directory);
        mixedInk(directory);
        warmLighting(directory);
    } catch (const std::exception &error) {
        std::cerr << error.what() << '\n';
        return 1;
    }
}
