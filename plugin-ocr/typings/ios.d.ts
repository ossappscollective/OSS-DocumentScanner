/** Apple Vision text recognition, see platforms/ios/src/VisionOcr.h */
declare class VisionOcr extends NSObject {
    static alloc(): VisionOcr; // inherited from NSObject

    static new(): VisionOcr; // inherited from NSObject

    /** the recognition languages of `VNRecognizeTextRequest` (accurate) on this iOS, like `fr-FR` */
    static supportedLanguages(): NSArray<string>;

    /**
     * `languages` are Vision tags, empty to detect the language. The EXIF orientation of the file is applied: the result is in pixels of the upright image.
     * `completion` is called on the main queue with the JSON result (same shape as MNNOcrResult), or with an error message.
     */
    static recognizeFileLanguagesCompletion(path: string, languages: NSArray<string> | string[], completion: (json: string | null, error: string | null) => void): void;

    /** same as recognizeFileLanguagesCompletion, the orientation of the UIImage is applied */
    static recognizeImageLanguagesCompletion(image: UIImage, languages: NSArray<string> | string[], completion: (json: string | null, error: string | null) => void): void;
}
