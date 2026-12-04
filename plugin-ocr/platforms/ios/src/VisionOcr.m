#import "VisionOcr.h"

#import <CoreGraphics/CoreGraphics.h>
#import <ImageIO/ImageIO.h>
#import <QuartzCore/QuartzCore.h>
#import <Vision/Vision.h>

static NSString *const kErrorDomain = @"VisionOcr";

static double nowMs(void) {
    return CACurrentMediaTime() * 1000.0;
}

// UIImageOrientation and CGImagePropertyOrientation do not have the same values
static CGImagePropertyOrientation orientationOf(UIImageOrientation orientation) {
    switch (orientation) {
        case UIImageOrientationUp:
            return kCGImagePropertyOrientationUp;
        case UIImageOrientationUpMirrored:
            return kCGImagePropertyOrientationUpMirrored;
        case UIImageOrientationDown:
            return kCGImagePropertyOrientationDown;
        case UIImageOrientationDownMirrored:
            return kCGImagePropertyOrientationDownMirrored;
        case UIImageOrientationLeftMirrored:
            return kCGImagePropertyOrientationLeftMirrored;
        case UIImageOrientationRight:
            return kCGImagePropertyOrientationRight;
        case UIImageOrientationRightMirrored:
            return kCGImagePropertyOrientationRightMirrored;
        case UIImageOrientationLeft:
            return kCGImagePropertyOrientationLeft;
    }
    return kCGImagePropertyOrientationUp;
}

// Orientations 5 to 8 turn the image on its side
static BOOL isSideways(CGImagePropertyOrientation orientation) {
    return orientation >= kCGImagePropertyOrientationLeftMirrored && orientation <= kCGImagePropertyOrientationLeft;
}

static NSArray<NSNumber *> *point(CGPoint corner, double width, double height) {
    // Vision is normalised, with the origin at the bottom-left
    return @[ @(corner.x * width), @((1 - corner.y) * height) ];
}

static NSDictionary *lineOf(VNRecognizedTextObservation *observation, double width, double height) {
    VNRecognizedText *candidate = [observation topCandidates:1].firstObject;
    if (!candidate) {
        return nil;
    }
    NSArray *quad = @[ point(observation.topLeft, width, height), point(observation.topRight, width, height), point(observation.bottomRight, width, height), point(observation.bottomLeft, width, height) ];
    double minX = INFINITY, maxX = -INFINITY, minY = INFINITY, maxY = -INFINITY;
    for (NSArray<NSNumber *> *corner in quad) {
        minX = MIN(minX, corner[0].doubleValue);
        maxX = MAX(maxX, corner[0].doubleValue);
        minY = MIN(minY, corner[1].doubleValue);
        maxY = MAX(maxY, corner[1].doubleValue);
    }
    NSDictionary *box = @{ @"x" : @(floor(minX)), @"y" : @(floor(minY)), @"width" : @(ceil(maxX) - floor(minX)), @"height" : @(ceil(maxY) - floor(minY)) };
    return @{ @"text" : candidate.string, @"confidence" : @(candidate.confidence), @"quad" : quad, @"box" : box };
}

// Runs on the calling thread. Returns the JSON, or nil with `error`
static NSString *recognize(CGImageRef image, CGImagePropertyOrientation orientation, NSArray<NSString *> *languages, NSString **error) {
    VNRecognizeTextRequest *request = [[VNRecognizeTextRequest alloc] init];
    request.recognitionLevel = VNRequestTextRecognitionLevelAccurate;
    request.usesLanguageCorrection = YES;
    if (languages.count > 0) {
        request.recognitionLanguages = languages;
    } else {
        request.automaticallyDetectsLanguage = YES;
    }
    const double start = nowMs();
    NSError *failure = nil;
    VNImageRequestHandler *handler = [[VNImageRequestHandler alloc] initWithCGImage:image orientation:orientation options:@{}];
    if (![handler performRequests:@[ request ] error:&failure]) {
        *error = failure.localizedDescription ?: @"Vision failed";
        return nil;
    }
    const double elapsed = nowMs() - start;
    // the observations are relative to the upright image
    const BOOL sideways = isSideways(orientation);
    const double width = sideways ? CGImageGetHeight(image) : CGImageGetWidth(image);
    const double height = sideways ? CGImageGetWidth(image) : CGImageGetHeight(image);
    NSMutableArray *lines = [NSMutableArray array];
    for (VNRecognizedTextObservation *observation in request.results) {
        NSDictionary *line = lineOf(observation, width, height);
        if (line) {
            [lines addObject:line];
        }
    }
    NSDictionary *result = @{ @"lines" : lines, @"imageWidth" : @(width), @"imageHeight" : @(height), @"detMs" : @0, @"recMs" : @(elapsed), @"detectedBoxes" : @(lines.count), @"rotation" : @0 };
    NSData *data = [NSJSONSerialization dataWithJSONObject:result options:0 error:&failure];
    if (!data) {
        *error = failure.localizedDescription ?: @"cannot encode the result";
        return nil;
    }
    return [[NSString alloc] initWithData:data encoding:NSUTF8StringEncoding];
}

static void runOffMainThread(NSArray<NSString *> *languages, VisionOcrCompletion completion, CGImageRef (^load)(CGImagePropertyOrientation *orientation, NSString **error)) {
    dispatch_async(dispatch_get_global_queue(QOS_CLASS_USER_INITIATED, 0), ^{
        NSString *json = nil;
        NSString *failure = nil;
        @autoreleasepool {
            CGImagePropertyOrientation orientation = kCGImagePropertyOrientationUp;
            CGImageRef image = load(&orientation, &failure);
            if (image) {
                json = recognize(image, orientation, languages, &failure);
                CGImageRelease(image);
            }
        }
        // JS runs on the main thread
        dispatch_async(dispatch_get_main_queue(), ^{
            completion(json, json ? nil : (failure ?: @"recognition failed"));
        });
    });
}

@implementation VisionOcr

+ (NSArray<NSString *> *)supportedLanguages {
    VNRecognizeTextRequest *request = [[VNRecognizeTextRequest alloc] init];
    request.recognitionLevel = VNRequestTextRecognitionLevelAccurate;
    return [request supportedRecognitionLanguagesAndReturnError:nil] ?: @[];
}

+ (void)recognizeFile:(NSString *)path languages:(NSArray<NSString *> *)languages completion:(VisionOcrCompletion)completion {
    runOffMainThread(languages, completion, ^CGImageRef(CGImagePropertyOrientation *orientation, NSString **error) {
        CGImageSourceRef source = CGImageSourceCreateWithURL((__bridge CFURLRef)[NSURL fileURLWithPath:path], NULL);
        CGImageRef image = source ? CGImageSourceCreateImageAtIndex(source, 0, NULL) : NULL;
        if (source) {
            NSDictionary *properties = CFBridgingRelease(CGImageSourceCopyPropertiesAtIndex(source, 0, NULL));
            NSNumber *exif = properties[(NSString *)kCGImagePropertyOrientation];
            if (exif) {
                *orientation = (CGImagePropertyOrientation)exif.unsignedIntValue;
            }
            CFRelease(source);
        }
        if (!image) {
            *error = [NSString stringWithFormat:@"cannot read the image %@", path];
        }
        return image;
    });
}

+ (void)recognizeImage:(UIImage *)image languages:(NSArray<NSString *> *)languages completion:(VisionOcrCompletion)completion {
    runOffMainThread(languages, completion, ^CGImageRef(CGImagePropertyOrientation *orientation, NSString **error) {
        if (!image.CGImage) {
            *error = @"cannot read the image pixels";
            return NULL;
        }
        *orientation = orientationOf(image.imageOrientation);
        return CGImageRetain(image.CGImage);
    });
}

@end
