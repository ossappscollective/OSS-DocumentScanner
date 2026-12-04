#import <CoreGraphics/CoreGraphics.h>
#import <Foundation/Foundation.h>

NS_ASSUME_NONNULL_BEGIN

// Mirrors ppocr::Options
@interface MNNOcrOptions : NSObject
@property(nonatomic) NSInteger detMaxSide;
@property(nonatomic) NSInteger threads;
@property(nonatomic) BOOL fp16;
@property(nonatomic) BOOL fixRotation;
@property(nonatomic) float binThresh;
@property(nonatomic) float boxThresh;
@property(nonatomic) float unclipRatio;
@property(nonatomic) float dropScore;
@end

@interface MNNOcrLine : NSObject
@property(nonatomic, copy) NSString *text;
@property(nonatomic) float confidence;
// 4 CGPoint values: top-left, top-right, bottom-right, bottom-left, in image pixels
@property(nonatomic, copy) NSArray<NSValue *> *quad;
@property(nonatomic) CGRect box;
@end

@interface MNNOcrResult : NSObject
@property(nonatomic, copy) NSArray<MNNOcrLine *> *lines;
@property(nonatomic) double detMs;
@property(nonatomic) double recMs;
@property(nonatomic) NSInteger detectedBoxes;
// degrees clockwise applied to the input: 0, 90, 180 or 270
@property(nonatomic) NSInteger rotation;
@end

@interface MNNOcrBridge : NSObject
- (nullable instancetype)initWithDetPath:(NSString *)detPath recPath:(NSString *)recPath dictPath:(NSString *)dictPath options:(MNNOcrOptions *)options error:(NSError **)error;
// `pixels` is 8 bit RGBA (alpha ignored)
- (nullable MNNOcrResult *)recognizeRGBA:(const uint8_t *)pixels width:(NSInteger)width height:(NSInteger)height bytesPerRow:(NSInteger)bytesPerRow error:(NSError **)error;
@end

NS_ASSUME_NONNULL_END
