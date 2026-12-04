#import "MNNOcrBridge.h"

#import <UIKit/UIKit.h>

#include <memory>
#include <opencv2/core.hpp>
#include <opencv2/imgproc.hpp>

#include "PPOcr.h"

@implementation MNNOcrOptions
@end

@implementation MNNOcrLine
@end

@implementation MNNOcrResult
@end

static NSError *makeError(const std::string &message) {
    return [NSError errorWithDomain:@"MNNOcr" code:1 userInfo:@{NSLocalizedDescriptionKey : [NSString stringWithUTF8String:message.c_str()]}];
}

@implementation MNNOcrBridge {
    std::unique_ptr<ppocr::Engine> _engine;
}

- (nullable instancetype)initWithDetPath:(NSString *)detPath recPath:(NSString *)recPath dictPath:(NSString *)dictPath options:(MNNOcrOptions *)options error:(NSError **)error {
    self = [super init];
    if (self) {
        ppocr::Options native;
        native.detMaxSide = (int)options.detMaxSide;
        native.numThreads = (int)options.threads;
        native.fp16 = options.fp16;
        native.fixRotation = options.fixRotation;
        native.binThresh = options.binThresh;
        native.boxThresh = options.boxThresh;
        native.unclipRatio = options.unclipRatio;
        native.dropScore = options.dropScore;
        _engine = std::make_unique<ppocr::Engine>(detPath.UTF8String, recPath.UTF8String, dictPath.UTF8String, native);
        if (!_engine->ok()) {
            if (error) {
                *error = makeError(_engine->error());
            }
            return nil;
        }
    }
    return self;
}

- (nullable MNNOcrResult *)recognizeRGBA:(const uint8_t *)pixels width:(NSInteger)width height:(NSInteger)height bytesPerRow:(NSInteger)bytesPerRow error:(NSError **)error {
    cv::Mat rgba((int)height, (int)width, CV_8UC4, (void *)pixels, (size_t)bytesPerRow);
    cv::Mat rgb;
    cv::cvtColor(rgba, rgb, cv::COLOR_RGBA2RGB);

    ppocr::Timings timings;
    const std::vector<ppocr::Line> lines = _engine->recognize(rgb, &timings);
    if (!_engine->ok()) {
        if (error) {
            *error = makeError(_engine->error());
        }
        return nil;
    }

    NSMutableArray<MNNOcrLine *> *converted = [NSMutableArray arrayWithCapacity:lines.size()];
    for (const ppocr::Line &line : lines) {
        MNNOcrLine *item = [MNNOcrLine new];
        item.text = [NSString stringWithUTF8String:line.text.c_str()] ?: @"";
        item.confidence = line.confidence;
        NSMutableArray<NSValue *> *quad = [NSMutableArray arrayWithCapacity:4];
        for (const cv::Point2f &point : line.quad) {
            [quad addObject:[NSValue valueWithCGPoint:CGPointMake(point.x, point.y)]];
        }
        item.quad = quad;
        item.box = CGRectMake(line.box.x, line.box.y, line.box.width, line.box.height);
        [converted addObject:item];
    }
    MNNOcrResult *result = [MNNOcrResult new];
    result.lines = converted;
    result.detMs = timings.detMs;
    result.recMs = timings.recMs;
    result.detectedBoxes = timings.detectedBoxes;
    result.rotation = timings.rotation;
    return result;
}

@end
