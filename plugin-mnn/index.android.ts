import { ImageSource } from '@nativescript/core';
import { wrapNativeException } from '@nativescript/core/utils';
import type { MNNOcrOptions, MNNOcrResult } from '.';

export class MNNOcr {
    private native: com.akylas.mnn.MNNOcr;

    constructor({ detModelPath, recModelPath, dictPath, ...options }: MNNOcrOptions) {
        try {
            this.native = new com.akylas.mnn.MNNOcr(detModelPath, recModelPath, dictPath, JSON.stringify(options));
        } catch (error) {
            throw wrapNativeException(error);
        }
    }

    recognize(image: ImageSource | string) {
        return new Promise<MNNOcrResult>((resolve, reject) => {
            const callback = new com.akylas.mnn.MNNOcr.Callback({
                onResult(json, error) {
                    if (error) {
                        reject(new Error(error));
                    } else {
                        resolve(JSON.parse(json));
                    }
                }
            });
            if (typeof image === 'string') {
                this.native.recognizeFile(image, callback);
            } else {
                this.native.recognize(image.android, callback);
            }
        });
    }

    destroy() {
        this.native.destroy();
    }
}
