#import <Foundation/Foundation.h>
#import <UIKit/UIKit.h>

NS_ASSUME_NONNULL_BEGIN

// `result` is the JSON of the OCR (empty when nothing was found), delivered on the main queue
@protocol TesseractOcrDelegate <NSObject>
- (void)onComplete:(nullable NSString *)result error:(nullable NSError *)error;
- (void)onProgress:(NSInteger)progress;
@end

// Tesseract OCR, see index.d.ts for the options and plugin-documentdetector/index.d.ts for the result (OCRData)
@interface TesseractOcr : NSObject

+ (void)ocrDocumentSync:(nullable UIImage *)image options:(NSString *)options delegate:(id<TesseractOcrDelegate>)delegate;
+ (void)ocrDocument:(nullable UIImage *)image options:(nullable NSString *)options delegate:(id<TesseractOcrDelegate>)delegate;
+ (void)ocrDocumentFromFile:(nullable NSString *)src options:(nullable NSString *)options delegate:(id<TesseractOcrDelegate>)delegate;

@end

NS_ASSUME_NONNULL_END
