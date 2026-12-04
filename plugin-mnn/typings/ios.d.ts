declare class MNNOcrNative extends NSObject {
    static alloc(): MNNOcrNative; // inherited from NSObject

    static new(): MNNOcrNative; // inherited from NSObject

    /** returns null and sets `error` when a model or the dictionary cannot be loaded, or `optionsJSON` is invalid */
    initWithDetPathRecPathDictPathOptionsJSONError(detPath: string, recPath: string, dictPath: string, optionsJSON: string, error?: interop.Pointer | interop.Reference<NSError>): this;

    /** `completion` is called on the main queue with the JSON result, or with an error message */
    recognizeFileCompletion(path: string, completion: (json: string, error: string) => void): void;

    /** `completion` is called on the main queue with the JSON result, or with an error message */
    recognizeImageCompletion(image: UIImage, completion: (json: string, error: string) => void): void;

    destroy(): void;
}
