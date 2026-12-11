import { TesseractEngine } from './engines/tesseract/engine';
import { languagesToSelect, planOcr, suggestAfterEmptyResult } from './plan';
import type { OcrPlan } from './plan';
import type { OcrAttempt, OcrBox, OcrEngine, OcrImage, OcrLine, OcrResult, Proposals } from './types';

export interface RecognizeOptions {
    /** any language tag, empty when the language is not known */
    languages?: string[];
    /** 0 to 100, only given while Tesseract runs: MNN and Vision have no progress, show an indeterminate one */
    onProgress?: (progress: number) => void;
}

export interface AttemptReport {
    attempt: OcrAttempt;
    lines: number;
    durationMs: number;
    error?: string;
}

export interface Recognition extends OcrResult {
    reports: AttemptReport[];
    /** what to download when no line was found on a large image */
    suggestion?: Proposals;
}

/** no engine can run: the models of the languages are not installed. The plan says what to download */
export class OcrUnavailableError extends Error {
    name = 'OcrUnavailableError';
    constructor(
        message: string,
        readonly plan: OcrPlan
    ) {
        super(message);
    }
}

/** every attempt failed */
export class OcrFailedError extends Error {
    name = 'OcrFailedError';
    constructor(
        message: string,
        readonly reports: AttemptReport[]
    ) {
        super(message);
    }
}

function intersectionOverUnion(first: OcrBox, second: OcrBox) {
    const width = Math.min(first.x + first.width, second.x + second.width) - Math.max(first.x, second.x);
    const height = Math.min(first.y + first.height, second.y + second.height) - Math.max(first.y, second.y);
    if (width <= 0 || height <= 0) {
        return 0;
    }
    const intersection = width * height;
    return intersection / (first.width * first.height + second.width * second.height - intersection);
}

/**
 * of two lines on the same spot (read by two engines) the most confident one stays, but the one of a preferred attempt always does.
 * Top to bottom, then left to right
 */
function mergeLines(results: { lines: OcrLine[]; preferred: boolean }[]): OcrLine[] {
    const kept: OcrLine[] = [];
    const keptPreferred = new Set<OcrLine>();
    for (const { lines, preferred } of [...results].sort((first, second) => Number(second.preferred) - Number(first.preferred))) {
        for (const line of lines) {
            const index = kept.findIndex((other) => intersectionOverUnion(other.box, line.box) > 0.5);
            if (index === -1) {
                kept.push(line);
                if (preferred) {
                    keptPreferred.add(line);
                }
            } else if (!keptPreferred.has(kept[index]) && line.confidence > kept[index].confidence) {
                kept[index] = line;
            }
        }
    }
    return kept.sort((first, second) => first.box.y - second.box.y || first.box.x - second.box.x);
}

/** one result for the attempts of a round: the one with the most lines gives the engine, model and size */
function mergeResults(attempts: { result: OcrResult; preferred: boolean }[]): OcrResult {
    if (attempts.length === 1) {
        return attempts[0].result;
    }
    const results = attempts.map((attempt) => attempt.result);
    const main = results.reduce((best, result) => (result.lines.length > best.lines.length ? result : best));
    return {
        ...main,
        lines: mergeLines(attempts.map(({ preferred, result }) => ({ lines: result.lines, preferred }))),
        durationMs: results.reduce((sum, result) => sum + result.durationMs, 0)
    };
}

export interface OcrOptions {
    /** asked at each use: the user wants Tesseract alone, whatever the other engines read better */
    tesseractOnly?(): boolean;
}

export class Ocr {
    /** the engines of the platform, in the order of their attempts in a round */
    constructor(
        readonly engines: readonly OcrEngine[],
        private readonly options: OcrOptions = {}
    ) {}

    /** the engines which plan and run now */
    private get active() {
        return this.options.tesseractOnly?.() ? this.engines.filter((engine) => engine.name === 'tesseract') : this.engines;
    }

    plan(languages: string[] = []): OcrPlan {
        return planOcr(this.active, languages);
    }

    /** the languages the user has to choose to get them read, see languagesToSelect */
    languagesToSelect(): string[] {
        return languagesToSelect(this.active);
    }

    /** whether a traineddata of the app is still read by something, see TesseractEngine.isDataUseful */
    isTesseractDataUseful(name: string): boolean {
        const tesseract = this.engines.find((engine) => engine instanceof TesseractEngine);
        return !!tesseract && tesseract.isDataUseful(name, this.active);
    }

    private async runAttempt(image: OcrImage, attempt: OcrAttempt, reports: AttemptReport[], onProgress?: (progress: number) => void) {
        const started = Date.now();
        try {
            const engine = this.engines.find((candidate) => candidate.name === attempt.engine);
            if (!engine) {
                throw new Error(`the ${attempt.engine} engine is not available`);
            }
            const result = await engine.run(image, attempt, onProgress);
            reports.push({ attempt, lines: result.lines.length, durationMs: result.durationMs });
            return result;
        } catch (error) {
            reports.push({ attempt, lines: 0, durationMs: Date.now() - started, error: error instanceof Error ? error.message : String(error) });
        }
    }

    /**
     * Runs the rounds of the plan until one finds lines (see OcrPlan.rounds). When none does and a round did run, the result has no line
     * and holds what to download when the image is large. Throws OcrUnavailableError when no round can run and OcrFailedError when all
     * the attempts failed.
     */
    async recognize(image: OcrImage, { languages = [], onProgress }: RecognizeOptions = {}): Promise<Recognition> {
        const plan = this.plan(languages);
        const reports: AttemptReport[] = [];
        let empty: OcrResult | undefined;
        for (const round of plan.rounds) {
            const results: { result: OcrResult; preferred: boolean }[] = [];
            for (const attempt of round) {
                const result = await this.runAttempt(image, attempt, reports, onProgress);
                if (result) {
                    results.push({ result, preferred: !!attempt.preferred });
                }
            }
            if (results.length) {
                const merged = mergeResults(results);
                if (merged.lines.length) {
                    return { ...merged, reports };
                }
                empty = merged;
            }
        }
        if (empty) {
            const suggestion = suggestAfterEmptyResult(this.active, languages, empty.imageWidth, empty.imageHeight);
            return { ...empty, reports, suggestion };
        }
        if (reports.length) {
            throw new OcrFailedError(`all the OCR attempts failed: ${reports.map((report) => report.error).join(', ')}`, reports);
        }
        throw new OcrUnavailableError('no OCR model is installed for these languages', plan);
    }
}
