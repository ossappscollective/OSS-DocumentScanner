import type { VisionBridge } from './engine';

type Completion = (json: string | null, error: string | null) => void;

function toStrings(native: NSArray<string>) {
    const strings: string[] = [];
    for (let index = 0; index < native.count; index++) {
        strings.push(native.objectAtIndex(index));
    }
    return strings;
}

function promiseOf<T>(start: (completion: Completion) => void) {
    return new Promise<T>((resolve, reject) => {
        start((json, error) => {
            if (error) {
                reject(new Error(error));
            } else {
                resolve(JSON.parse(json));
            }
        });
    });
}

/** iOS only: the symbols of VisionOcr are not there on Android */
export const visionBridge: VisionBridge = {
    supportedLanguages: () => toStrings(VisionOcr.supportedLanguages()),
    recognize(image, languages) {
        return promiseOf((completion) => {
            if (typeof image === 'string') {
                VisionOcr.recognizeFileLanguagesCompletion(image, languages, completion);
            } else {
                VisionOcr.recognizeImageLanguagesCompletion(image.ios, languages, completion);
            }
        });
    }
};
