import { isKnownLanguage, normalizeLanguage, tesseractCode } from '../../languages';
import { AFFINITY } from '../../types';
import type { EngineProposals, OcrAttempt, OcrBox, OcrEngine, OcrImage, OcrLine, OcrResult } from '../../types';

export interface TesseractOptions {
    dataPath: string;
    language: string;
    detectContours: number;
    iteratorLevel: number;
    trim: boolean;
}

/** what plugin-tesseract gives (OCRData of plugin-documentdetector) */
export interface TesseractData {
    blocks: { box: OcrBox; text: string; /** 0 to 100 */ confidence: number }[];
    imageWidth: number;
    imageHeight: number;
}

export interface TessdataProposal {
    /** the name of the traineddata */
    name: string;
    languages: string[];
    /** better: Tesseract reads it better than the MNN models, only: there is no MNN model for it */
    reason: 'better' | 'only';
}

export interface TesseractEngineOptions {
    fromFile(path: string, options: TesseractOptions, onProgress?: (progress: number) => void): Promise<TesseractData | null>;
    fromImage(image: Exclude<OcrImage, string>, options: TesseractOptions, onProgress?: (progress: number) => void): Promise<TesseractData | null>;
    /** the folder with the traineddata */
    dataPath(): string;
    /** the names of the installed traineddata */
    installedData(): string[];
    now?(): number;
}

/** the iterator level of the app: one block per text line */
const TEXT_LINE_LEVEL = 2;

/** the languages whose text Tesseract reads better than the MNN models: tried first when its traineddata is there */
export const PREFER_TESSERACT = new Set(['vi', 'ar']);

/**
 * Tesseract through plugin-tesseract, with the options of OCRService: a small fallback for the languages that have no MNN model (Hebrew...)
 * and for the ones it reads better. The traineddata are the job of the app.
 */
export class TesseractEngine implements OcrEngine {
    readonly name = 'tesseract';

    constructor(private readonly options: TesseractEngineOptions) {}

    async run(image: OcrImage, attempt: OcrAttempt, onProgress?: (progress: number) => void): Promise<OcrResult> {
        const now = this.options.now ?? Date.now;
        const options: TesseractOptions = { dataPath: this.options.dataPath(), language: attempt.codes.join('+'), detectContours: 0, iteratorLevel: TEXT_LINE_LEVEL, trim: false };
        const start = now();
        const data = typeof image === 'string' ? await this.options.fromFile(image, options, onProgress) : await this.options.fromImage(image, options, onProgress);
        const lines = (data?.blocks ?? [])
            .filter((block) => block.text.trim())
            .map(({ box, confidence, text }): OcrLine => {
                const right = box.x + box.width;
                const bottom = box.y + box.height;
                return {
                    text,
                    confidence: confidence / 100,
                    box,
                    quad: [
                        [box.x, box.y],
                        [right, box.y],
                        [right, bottom],
                        [box.x, bottom]
                    ]
                };
            });
        return { engine: 'tesseract', model: options.language, lines, imageWidth: data?.imageWidth ?? 0, imageHeight: data?.imageHeight ?? 0, durationMs: now() - start, rotation: 0 };
    }

    private hasData(language: string) {
        return this.options.installedData().includes(tesseractCode(language) ?? '');
    }

    potential(language: string) {
        if (!tesseractCode(language)) {
            return undefined;
        }
        return PREFER_TESSERACT.has(language) ? AFFINITY.better : AFFINITY.fallback;
    }

    affinity(language: string) {
        return this.hasData(language) ? this.potential(language) : undefined;
    }

    private attempt(languages: string[]): OcrAttempt[] {
        return languages.length ? [{ engine: 'tesseract', languages, codes: languages.flatMap((id) => tesseractCode(id) ?? []) }] : [];
    }

    attempts(languages: string[]): OcrAttempt[] {
        // its lines win on the same spot as the ones of the other attempts of the round
        const preferred = languages.some((id) => PREFER_TESSERACT.has(id));
        return this.attempt(languages).map((attempt) => (preferred ? { ...attempt, preferred } : attempt));
    }

    fallback(languages: string[]) {
        return languages.every((id) => this.hasData(id)) ? this.attempt(languages)[0] : undefined;
    }

    propose(languages: string[]): EngineProposals {
        const tessdata = languages.flatMap((id): TessdataProposal[] => {
            const name = tesseractCode(id);
            return name && !this.options.installedData().includes(name) ? [{ name, languages: [id], reason: PREFER_TESSERACT.has(id) ? 'better' : 'only' }] : [];
        });
        return { tessdata };
    }

    /**
     * Whether a traineddata of the app is still read: only the languages no other engine reads, and the ones Tesseract reads better. The others
     * were downloaded when Tesseract was the only engine and have no use now. `others` are the other engines.
     */
    isDataUseful(name: string, others: readonly OcrEngine[]) {
        const id = normalizeLanguage(name);
        const potential = isKnownLanguage(id) ? this.potential(id) : undefined;
        return potential !== undefined && !others.some((other) => !other.builtin && (other.potential(id) ?? -1) > potential);
    }
}
