import { ImageSource, Utils } from '@nativescript/core';
import { wrapNativeException } from '@nativescript/core/utils';
import type { OCRData } from 'plugin-documentdetector';
import type { DetectOptions } from '.';

function androidFunctionCallbackPromise<T>(onCallback: (calback: com.akylas.tesseract.TesseractOcr.FunctionCallback) => void, transformer = (v) => v) {
    return new Promise<T>((resolve, reject) => {
        onCallback(
            new com.akylas.tesseract.TesseractOcr.FunctionCallback({
                onResult(e, result) {
                    if (e) {
                        reject(wrapNativeException(e));
                    } else {
                        try {
                            resolve(transformer(result));
                        } catch (error) {
                            reject(error);
                        }
                    }
                }
            })
        );
    });
}

function createProgress(onProgress?: (progress: number) => void) {
    return onProgress ? new com.akylas.tesseract.TesseractOcr.FunctionCallbackProgress({ onProgress }) : undefined;
}

export async function ocrDocument(editingImage: ImageSource, options?: Partial<DetectOptions>, onProgress?: (progress: number) => void) {
    return androidFunctionCallbackPromise<OCRData>(
        (callback) => {
            com.akylas.tesseract.TesseractOcr.ocrDocument(editingImage.android, callback, options ? JSON.stringify(options) : '', createProgress(onProgress));
        },
        (r) => (r ? JSON.parse(r) : null)
    );
}
export async function ocrDocumentFromFile(src: string, options?: Partial<DetectOptions>, onProgress?: (progress: number) => void) {
    return androidFunctionCallbackPromise<OCRData>(
        (callback) => {
            com.akylas.tesseract.TesseractOcr.ocrDocumentFromFile(Utils.android.getApplicationContext(), src, callback, options ? JSON.stringify(options) : '', createProgress(onProgress));
        },
        (r) => (r ? JSON.parse(r) : null)
    );
}
