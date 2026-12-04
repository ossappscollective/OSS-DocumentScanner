import { ImageSource } from '@nativescript/core';
import type { MNNOcrOptions, MNNOcrResult } from '.';

export class MNNOcr {
    private native: MNNOcrNative;

    constructor({ detModelPath, dictPath, recModelPath, ...options }: MNNOcrOptions) {
        const error = new interop.Reference<NSError>();
        this.native = MNNOcrNative.alloc().initWithDetPathRecPathDictPathOptionsJSONError(detModelPath, recModelPath, dictPath, JSON.stringify(options), error);
        if (!this.native) {
            throw new Error(error.value?.localizedDescription ?? 'cannot load the models');
        }
    }

    recognize(image: ImageSource | string) {
        return new Promise<MNNOcrResult>((resolve, reject) => {
            const completion = (json: string, error: string) => {
                if (error) {
                    reject(new Error(error));
                } else {
                    resolve(JSON.parse(json));
                }
            };
            if (typeof image === 'string') {
                this.native.recognizeFileCompletion(image, completion);
            } else {
                this.native.recognizeImageCompletion(image.ios, completion);
            }
        });
    }

    destroy() {
        this.native.destroy();
    }
}
