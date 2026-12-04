#import <Foundation/Foundation.h>
#import <UIKit/UIKit.h>

NS_ASSUME_NONNULL_BEGIN

// Called on the main queue: `json` is the result, `error` is set when it failed
typedef void (^MNNOcrCompletion)(NSString *_Nullable json, NSString *_Nullable error);

// PP-OCR (detection + recognition) on MNN, see index.d.ts for the options and the JSON result
@interface MNNOcrNative : NSObject

// Loads the models on the calling thread. `optionsJSON` is a JSON object, every key is optional
- (nullable instancetype)initWithDetPath:(NSString *)detPath recPath:(NSString *)recPath dictPath:(NSString *)dictPath optionsJSON:(nullable NSString *)optionsJSON error:(NSError **)error;

// The pixels are read as the image is drawn, so its orientation is applied
- (void)recognizeImage:(UIImage *)image completion:(MNNOcrCompletion)completion;

// The pixels of the file as they are stored: the EXIF orientation is not applied
- (void)recognizeFile:(NSString *)path completion:(MNNOcrCompletion)completion;

// Frees the models once the running recognitions are done. Later calls report an error
- (void)destroy;

@end

NS_ASSUME_NONNULL_END
