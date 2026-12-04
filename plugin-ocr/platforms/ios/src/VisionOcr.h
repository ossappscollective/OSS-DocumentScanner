#import <Foundation/Foundation.h>
#import <UIKit/UIKit.h>

NS_ASSUME_NONNULL_BEGIN

// Called on the main queue: `json` is the result, `error` is set when it failed
typedef void (^VisionOcrCompletion)(NSString *_Nullable json, NSString *_Nullable error);

// Apple Vision text recognition (VNRecognizeTextRequest, accurate), with the JSON result of plugin-mnn:
// {lines: [{text, confidence, quad, box}], imageWidth, imageHeight, detMs, recMs, detectedBoxes, rotation}.
// Coordinates are in pixels of the upright image (top-left origin), one line per text line, top to bottom.
// Vision confidence only takes the values 0.3, 0.5 and 1: it says nothing about the quality of the text.
@interface VisionOcr : NSObject

// The recognition languages of this iOS version (like `fr-FR`): it changes with the version.
// A language that is not in it is silently read as nothing.
+ (NSArray<NSString *> *)supportedLanguages;

// `languages` are Vision tags, empty to let Vision detect the language. Runs off the main thread.
// The EXIF orientation of the file is applied.
+ (void)recognizeFile:(NSString *)path languages:(NSArray<NSString *> *)languages completion:(VisionOcrCompletion)completion;

// Same, the orientation of the UIImage is applied
+ (void)recognizeImage:(UIImage *)image languages:(NSArray<NSString *> *)languages completion:(VisionOcrCompletion)completion;

@end

NS_ASSUME_NONNULL_END
