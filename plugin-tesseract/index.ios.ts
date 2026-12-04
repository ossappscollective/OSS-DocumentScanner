import { ImageSource } from '@nativescript/core';
import type { OCRData } from 'plugin-documentdetector';
import type { DetectOptions } from '.';

const runningPromises = new Set();

// we use wrapPromiseWithCompletionHandler to hold a reference to the promise while doing async native work.
// if we don't a GC might happen and it wouldnt know the current context.
// thus we could loose native references stored in the async method waiting for that promise.
async function wrapPromiseWithCompletionHandler<T = any>(callback: (delegate: TesseractOcrDelegateImpl) => void, progress?: (progress: number) => void) {
    const promise = new Promise<T>((resolve, reject) => {
        try {
            callback(
                TesseractOcrDelegateImpl.initWithResolveReject(
                    (res) => {
                        resolve(res);
                        runningPromises.delete(promise);
                    },
                    (err) => {
                        reject(err);
                        runningPromises.delete(promise);
                    },
                    progress
                )
            );
        } catch (error) {
            reject(error);
        }
    });
    runningPromises.add(promise);
    return promise;
}

@NativeClass
class TesseractOcrDelegateImpl extends NSObject implements TesseractOcrDelegate {
    static ObjCProtocols = [TesseractOcrDelegate];
    resolve;
    reject;
    progress;
    onCompleteError(result: string, error: NSError): void {
        if (error) {
            this.reject(error);
        } else {
            this.resolve(result ? JSON.parse(result) : null);
        }
    }
    onProgress(progress: number): void {
        this.progress?.(progress);
    }

    static initWithResolveReject(resolve, reject, progress?) {
        const delegate = TesseractOcrDelegateImpl.new() as TesseractOcrDelegateImpl;
        delegate.resolve = resolve;
        delegate.reject = reject;
        delegate.progress = progress;
        return delegate;
    }
}

export async function ocrDocument(editingImage: ImageSource | UIImage, options?: Partial<DetectOptions>, onProgress?: (progress: number) => void) {
    return wrapPromiseWithCompletionHandler<OCRData>(
        (delegate) => TesseractOcr.ocrDocumentOptionsDelegate(editingImage['ios'] || editingImage, options ? JSON.stringify(options) : '', delegate),
        onProgress
    );
}
export async function ocrDocumentFromFile(src: string, options?: Partial<DetectOptions>, onProgress?: (progress: number) => void) {
    return wrapPromiseWithCompletionHandler<OCRData>((delegate) => TesseractOcr.ocrDocumentFromFileOptionsDelegate(src, options ? JSON.stringify(options) : '', delegate), onProgress);
}
