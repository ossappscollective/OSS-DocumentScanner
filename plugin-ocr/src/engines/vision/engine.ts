import { normalizeLanguage } from '../../languages';
import { AFFINITY } from '../../types';
import type { OcrAttempt, OcrEngine, OcrImage, OcrLine, OcrResult } from '../../types';

export interface VisionBridgeResult {
    lines: OcrLine[];
    imageWidth: number;
    imageHeight: number;
}

/** the native side, see platforms/ios/src/VisionOcr.h */
export interface VisionBridge {
    supportedLanguages(): string[];
    /** `languages` are Vision tags, empty to let it detect the language */
    recognize(image: OcrImage, languages: string[]): Promise<VisionBridgeResult>;
}

/** Apple Vision, iOS only. It reads the rotated pages itself and the EXIF orientation of a file */
export class VisionEngine implements OcrEngine {
    readonly name = 'vision';
    readonly builtin = true;
    private tags: Map<string, string> | undefined;

    constructor(
        private readonly bridge: VisionBridge,
        private readonly now: () => number = Date.now
    ) {}

    /** canonical language -> the Vision tag that reads it, what this iOS supports */
    private get supported() {
        if (!this.tags) {
            this.tags = new Map();
            for (const tag of this.bridge.supportedLanguages()) {
                const id = normalizeLanguage(tag);
                if (!this.tags.has(id)) {
                    this.tags.set(id, tag);
                }
            }
        }
        return this.tags;
    }

    async run(image: OcrImage, attempt: OcrAttempt): Promise<OcrResult> {
        const start = this.now();
        const { imageHeight, imageWidth, lines } = await this.bridge.recognize(image, attempt.codes);
        return { engine: 'vision', model: attempt.codes.join('+') || 'auto', lines, imageWidth, imageHeight, durationMs: this.now() - start, rotation: 0 };
    }

    affinity(language: string) {
        return this.supported.has(language) ? AFFINITY.best : undefined;
    }

    potential(language: string) {
        return this.affinity(language);
    }

    readsByDefault(language: string) {
        return this.supported.has(language);
    }

    attempts(languages: string[]): OcrAttempt[] {
        return [{ engine: 'vision', languages, codes: languages.flatMap((id) => this.supported.get(id) ?? []) }];
    }

    /** the user may have chosen the wrong languages: Vision detects it itself */
    detect(languages: string[]): OcrAttempt | undefined {
        return languages.some((id) => this.supported.has(id)) ? { engine: 'vision', languages: [], codes: [] } : undefined;
    }

    propose() {
        return {};
    }
}
