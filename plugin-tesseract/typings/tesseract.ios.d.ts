declare class TesseractOcr extends NSObject {
    static alloc(): TesseractOcr; // inherited from NSObject

    static new(): TesseractOcr; // inherited from NSObject

    static ocrDocumentFromFileOptionsDelegate(src: string, options: string, delegate: TesseractOcrDelegate): void;

    static ocrDocumentOptionsDelegate(image: UIImage, options: string, delegate: TesseractOcrDelegate): void;

    static ocrDocumentSyncOptionsDelegate(image: UIImage, options: string, delegate: TesseractOcrDelegate): void;
}

interface TesseractOcrDelegate extends NSObjectProtocol {
    onCompleteError(result: string, error: NSError): void;

    onProgress(progress: number): void;
}
declare var TesseractOcrDelegate: {
    prototype: TesseractOcrDelegate;
};
