declare namespace com {
    export namespace akylas {
        export namespace mnn {
            export namespace MNNOcr {
                export class Callback {
                    constructor(implementation: {
                        /** exactly one of the two is not null */
                        onResult: (json: string, error: string) => void;
                    });
                    onResult(json: string, error: string): void;
                }
            }
            export class MNNOcr {
                /** throws when the libraries or the models cannot be loaded. `optionsJson`: detMaxSide, threads, fp16, fixRotation, binThresh, boxThresh, unclipRatio, dropScore (all optional) */
                constructor(detPath: string, recPath: string, dictPath: string, optionsJson: string);
                /** the bitmap must stay alive until the callback is called */
                recognize(bitmap: android.graphics.Bitmap, callback: MNNOcr.Callback): void;
                /** the EXIF orientation is not applied */
                recognizeFile(path: string, callback: MNNOcr.Callback): void;
                /** frees the models once the call in progress is done, does not block */
                destroy(): void;
            }
        }
    }
}
