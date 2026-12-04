#import "TesseractOcr.h"

#import <QuartzCore/QuartzCore.h>
#import <CoreMedia/CoreMedia.h>
#import <WebKit/WebKit.h>
#import "NativeScriptEmbedder.h"

// ImageUtils (readImageFromFileSync) is in the Swift code of the app, its header needs the imports above
#import "nsdocumentscanner-Swift.h"
#import <opencv2/opencv.hpp>
#import <DocumentOCR.h>

// the OpenCV framework has no imgcodecs (UIImageToMat)
static cv::Mat matFromImage(UIImage* image) {
  CGImageRef cgImage = image.CGImage;
  cv::Mat mat((int)CGImageGetHeight(cgImage), (int)CGImageGetWidth(cgImage), CV_8UC4);
  CGColorSpaceRef colorSpace = CGColorSpaceCreateDeviceRGB();
  CGContextRef context = CGBitmapContextCreate(mat.data, mat.cols, mat.rows, 8, mat.step[0], colorSpace, kCGImageAlphaNoneSkipLast);
  CGContextDrawImage(context, CGRectMake(0, 0, mat.cols, mat.rows), cgImage);
  CGContextRelease(context);
  CGColorSpaceRelease(colorSpace);
  return mat;
}

@implementation TesseractOcr

+(void)ocrDocumentSync:(UIImage*)image options:(NSString*)options delegate:(id<TesseractOcrDelegate>)delegate {
  @try {
    cv::Mat srcBitmapMat = matFromImage(image);
    std::optional<std::function<void(int)>> progressLambda = [&](int progress)
    {
      // the JS callback updates the UI
      dispatch_async(dispatch_get_main_queue(), ^(void) {
        [delegate onProgress:progress];
      });
    };

    std::string result = detector::DocumentOCR::detectText(srcBitmapMat, std::string([options UTF8String]), progressLambda);

    dispatch_async(dispatch_get_main_queue(), ^(void) {
      [delegate onComplete:[NSString stringWithUTF8String:result.c_str()] error:nil];

    });
  }
  @catch (NSException *exception) {
    NSMutableDictionary *info = [exception.userInfo mutableCopy]?:[[NSMutableDictionary alloc] init];

    [info addEntriesFromDictionary: [exception dictionaryWithValuesForKeys:@[@"ExceptionName", @"ExceptionReason", @"ExceptionCallStackReturnAddresses", @"ExceptionCallStackSymbols"]]];
    [info addEntriesFromDictionary:@{NSLocalizedDescriptionKey: exception.name, NSLocalizedFailureReasonErrorKey:exception.reason }];
    NSError* err = [NSError errorWithDomain:@"OCRError" code:-10 userInfo:info];
    dispatch_async(dispatch_get_main_queue(), ^(void) {
      [delegate onComplete:nil error:err];

    });
  }
}

+(void)ocrDocument:(UIImage*)image options:(NSString*)options delegate:(id<TesseractOcrDelegate>)delegate {
  dispatch_async(dispatch_get_global_queue(DISPATCH_QUEUE_PRIORITY_DEFAULT, 0), ^{
    [self ocrDocumentSync:image options:options delegate:delegate];
  });
}
+(void)ocrDocumentFromFile:(NSString*)src options:(NSString*)options delegate:(id<TesseractOcrDelegate>)delegate {
  dispatch_async(dispatch_get_global_queue(DISPATCH_QUEUE_PRIORITY_DEFAULT, 0), ^{
    UIImage* image = [ImageUtils readImageFromFileSync:src :options];
    [self ocrDocumentSync:image options:options delegate:delegate];
  });
}

@end
