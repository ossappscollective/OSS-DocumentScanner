#import "MNNOcrNative.h"

#import <CoreGraphics/CoreGraphics.h>
#import <ImageIO/ImageIO.h>

#include <memory>
#include <opencv2/core.hpp>
#include <opencv2/imgproc.hpp>

#include "PPOcr.h"
#include "PPOcrJson.h"

static NSString *const kErrorDomain = @"MNNOcr";

static NSError *makeError(NSString *message) {
    return [NSError errorWithDomain:kErrorDomain code:1 userInfo:@{NSLocalizedDescriptionKey : message}];
}

// RGB copy of the pixels. White behind transparent pixels
static bool drawToRgb(CGImageRef image, UIImage *orientedImage, cv::Mat &rgb) {
    // UIImage.size already follows the orientation, in points
    const size_t width = orientedImage ? (size_t)lround(orientedImage.size.width * orientedImage.scale) : CGImageGetWidth(image);
    const size_t height = orientedImage ? (size_t)lround(orientedImage.size.height * orientedImage.scale) : CGImageGetHeight(image);
    if (width == 0 || height == 0) {
        return false;
    }
    cv::Mat rgba((int)height, (int)width, CV_8UC4);
    CGColorSpaceRef colorSpace = CGColorSpaceCreateDeviceRGB();
    CGContextRef context = CGBitmapContextCreate(rgba.data, width, height, 8, rgba.step[0], colorSpace, kCGImageAlphaNoneSkipLast | kCGBitmapByteOrder32Big);
    CGColorSpaceRelease(colorSpace);
    if (!context) {
        return false;
    }
    CGContextSetRGBFillColor(context, 1, 1, 1, 1);
    CGContextFillRect(context, CGRectMake(0, 0, width, height));
    if (orientedImage) {
        // UIKit draws the orientation in; its origin is top-left, Core Graphics' is bottom-left
        UIGraphicsPushContext(context);
        CGContextTranslateCTM(context, 0, height);
        CGContextScaleCTM(context, 1, -1);
        [orientedImage drawInRect:CGRectMake(0, 0, width, height)];
        UIGraphicsPopContext();
    } else {
        CGContextDrawImage(context, CGRectMake(0, 0, width, height), image);
    }
    CGContextRelease(context);
    cv::cvtColor(rgba, rgb, cv::COLOR_RGBA2RGB);
    return true;
}

@implementation MNNOcrNative {
    std::unique_ptr<ppocr::Engine> _engine;
    // one recognition at a time: the engine is not thread safe
    dispatch_queue_t _queue;
    // only touched on _queue
    BOOL _destroyed;
}

- (nullable instancetype)initWithDetPath:(NSString *)detPath recPath:(NSString *)recPath dictPath:(NSString *)dictPath optionsJSON:(nullable NSString *)optionsJSON error:(NSError **)error {
    self = [super init];
    if (!self) {
        return nil;
    }
    ppocr::Options options;
    options.detMaxSide = 1920;
    if (optionsJSON.length > 0) {
        NSError *parseError = nil;
        id parsed = [NSJSONSerialization JSONObjectWithData:[optionsJSON dataUsingEncoding:NSUTF8StringEncoding] options:0 error:&parseError];
        if (![parsed isKindOfClass:[NSDictionary class]]) {
            if (error) {
                *error = makeError([NSString stringWithFormat:@"invalid options: %@", parseError.localizedDescription ?: @"not a JSON object"]);
            }
            return nil;
        }
        NSDictionary *values = parsed;
        if (NSNumber *value = values[@"detMaxSide"]) options.detMaxSide = value.intValue;
        if (NSNumber *value = values[@"threads"]) options.numThreads = value.intValue;
        if (NSNumber *value = values[@"fp16"]) options.fp16 = value.boolValue;
        if (NSNumber *value = values[@"fixRotation"]) options.fixRotation = value.boolValue;
        if (NSNumber *value = values[@"binThresh"]) options.binThresh = value.floatValue;
        if (NSNumber *value = values[@"boxThresh"]) options.boxThresh = value.floatValue;
        if (NSNumber *value = values[@"unclipRatio"]) options.unclipRatio = value.floatValue;
        if (NSNumber *value = values[@"dropScore"]) options.dropScore = value.floatValue;
    }
    try {
        _engine = std::make_unique<ppocr::Engine>(detPath.UTF8String, recPath.UTF8String, dictPath.UTF8String, options);
    } catch (const std::exception &exception) {
        if (error) {
            *error = makeError([NSString stringWithUTF8String:exception.what()] ?: @"cannot load the models");
        }
        return nil;
    }
    if (!_engine->ok()) {
        if (error) {
            *error = makeError([NSString stringWithUTF8String:_engine->error().c_str()] ?: @"cannot load the models");
        }
        return nil;
    }
    _queue = dispatch_queue_create("com.akylas.mnn.ocr", DISPATCH_QUEUE_SERIAL);
    return self;
}

- (void)runOnQueue:(MNNOcrCompletion)completion load:(bool (^)(cv::Mat &rgb, NSString *__autoreleasing *failure))load {
    dispatch_async(_queue, ^{
        NSString *json = nil;
        NSString *failure = nil;
        @autoreleasepool {
            if (self->_destroyed) {
                failure = @"MNNOcr was destroyed";
            } else {
                cv::Mat rgb;
                if (load(rgb, &failure)) {
                    try {
                        ppocr::Timings timings;
                        const std::vector<ppocr::Line> lines = self->_engine->recognize(rgb, &timings);
                        if (!self->_engine->ok()) {
                            failure = [NSString stringWithUTF8String:self->_engine->error().c_str()];
                        } else {
                            json = [NSString stringWithUTF8String:ppocr::toJson(lines, timings, rgb.cols, rgb.rows).c_str()];
                        }
                    } catch (const std::exception &exception) {
                        failure = [NSString stringWithUTF8String:exception.what()];
                    }
                }
            }
        }
        // JS runs on the main thread
        dispatch_async(dispatch_get_main_queue(), ^{
            completion(json, json ? nil : (failure ?: @"recognition failed"));
        });
    });
}

- (void)recognizeImage:(UIImage *)image completion:(MNNOcrCompletion)completion {
    [self runOnQueue:completion
                load:^bool(cv::Mat &rgb, NSString *__autoreleasing *failure) {
                    if (!image.CGImage || !drawToRgb(nullptr, image, rgb)) {
                        *failure = @"cannot read the image pixels";
                        return false;
                    }
                    return true;
                }];
}

- (void)recognizeFile:(NSString *)path completion:(MNNOcrCompletion)completion {
    [self runOnQueue:completion
                load:^bool(cv::Mat &rgb, NSString *__autoreleasing *failure) {
                    CGImageSourceRef source = CGImageSourceCreateWithURL((__bridge CFURLRef)[NSURL fileURLWithPath:path], nullptr);
                    // the stored pixels, without the EXIF orientation
                    CGImageRef image = source ? CGImageSourceCreateImageAtIndex(source, 0, nullptr) : nullptr;
                    if (source) {
                        CFRelease(source);
                    }
                    if (!image) {
                        *failure = [NSString stringWithFormat:@"cannot read the image %@", path];
                        return false;
                    }
                    const bool loaded = drawToRgb(image, nil, rgb);
                    CGImageRelease(image);
                    if (!loaded) {
                        *failure = @"cannot read the image pixels";
                    }
                    return loaded;
                }];
}

- (void)destroy {
    // queued after the running recognitions, before any later call
    dispatch_async(_queue, ^{
        self->_destroyed = YES;
        self->_engine.reset();
    });
}

@end
