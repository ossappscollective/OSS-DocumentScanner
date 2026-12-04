declare namespace com {
    export namespace akylas {
        export namespace tesseract {
            export class TesseractOcr extends java.lang.Object {
                public static class: java.lang.Class<com.akylas.tesseract.TesseractOcr>;
                public static ocrDocumentSync(bitmap: globalAndroid.graphics.Bitmap, callback: TesseractOcr.FunctionCallback, options?: string, progress?: TesseractOcr.FunctionCallbackProgress): void;
                public static ocrDocument(bitmap: globalAndroid.graphics.Bitmap, callback: TesseractOcr.FunctionCallback, options?: string, progress?: TesseractOcr.FunctionCallbackProgress): void;
                public static ocrDocumentFromFile(
                    context: globalAndroid.content.Context,
                    src: string,
                    callback: TesseractOcr.FunctionCallback,
                    options?: string,
                    progress?: TesseractOcr.FunctionCallbackProgress
                ): void;
            }
            export namespace TesseractOcr {
                export class FunctionCallback extends java.lang.Object {
                    public static class: java.lang.Class<com.akylas.tesseract.TesseractOcr.FunctionCallback>;
                    public constructor(implementation: { onResult(param0: java.lang.Exception, param1: any): void });
                    public constructor();
                    public onResult(param0: java.lang.Exception, param1: any): void;
                }
                export class FunctionCallbackProgress extends java.lang.Object {
                    public static class: java.lang.Class<com.akylas.tesseract.TesseractOcr.FunctionCallbackProgress>;
                    public constructor(implementation: { onProgress(param0: number): void });
                    public constructor();
                    public onProgress(param0: number): void;
                }
            }
        }
    }
}
