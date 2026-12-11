import { describe, expect, it } from 'vitest';
import { Ocr, OcrFailedError, OcrUnavailableError } from './recognize';
import { createTestEngines } from './testing';
import type { TestEnvironment } from './testing';
import type { OcrAttempt, OcrEngine, OcrEngineName, OcrLine, OcrResult } from './types';

const TINY = 'multi_PP-OCRv6_rec_tiny';

function line(text: string, y: number, confidence = 0.9, x = 10): OcrLine {
    const box = { x, y, width: 200, height: 20 };
    return {
        text,
        confidence,
        box,
        quad: [
            [x, y],
            [x + 200, y],
            [x + 200, y + 20],
            [x, y + 20]
        ]
    };
}

function result(engine: OcrEngineName, lines: OcrLine[], extra: Partial<OcrResult> = {}): OcrResult {
    return { engine, lines, imageWidth: 3000, imageHeight: 4000, durationMs: 10, rotation: 0, ...extra };
}

type Behavior = OcrLine[] | Error | ((attempt: OcrAttempt) => OcrLine[]);

/** an engine of the test that answers what the test says, and remembers its attempts */
function stub(engines: OcrEngine[], name: OcrEngineName, behavior: Behavior) {
    const attempts: OcrAttempt[] = [];
    const engine = engines.find((candidate) => candidate.name === name);
    if (!engine) {
        throw new Error(`no ${name} engine`);
    }
    engine.run = async (_image, attempt) => {
        attempts.push(attempt);
        if (behavior instanceof Error) {
            throw behavior;
        }
        return result(name, typeof behavior === 'function' ? behavior(attempt) : behavior, { model: attempt.model });
    };
    return attempts;
}

function createOcr(environment: TestEnvironment = {}) {
    const engines = createTestEngines({ installedModels: [TINY], ...environment });
    return { engines, ocr: new Ocr(engines) };
}

describe('Ocr.recognize', () => {
    it('returns the first round that finds lines, without running the next ones', async () => {
        const { engines, ocr } = createOcr({ tesseractData: ['fra'] });
        stub(engines, 'mnn', [line('hello', 10)]);
        const tesseract = stub(engines, 'tesseract', [line('other', 10)]);
        const recognition = await ocr.recognize('/page.jpg', { languages: ['fr'] });
        expect(recognition.engine).toBe('mnn');
        expect(recognition.model).toBe(TINY);
        expect(recognition.lines.map((found) => found.text)).toEqual(['hello']);
        expect(recognition.reports.map((report) => [report.attempt.engine, report.lines])).toEqual([['mnn', 1]]);
        expect(tesseract).toHaveLength(0);
        expect(recognition.suggestion).toBeUndefined();
    });

    it('reads with the model of the quality of the engine', async () => {
        const small = 'multi_PP-OCRv6_rec_small';
        const { engines, ocr } = createOcr({ installedModels: [TINY, small], quality: 'accurate' });
        const attempts = stub(engines, 'mnn', [line('hello', 10)]);
        await ocr.recognize('/page.jpg', { languages: ['en'] });
        expect(attempts[0].model).toBe(small);
    });

    it('goes to the next round when a round finds no line', async () => {
        const { engines, ocr } = createOcr({ visionLanguages: ['fr-FR'] });
        const vision = stub(engines, 'vision', []);
        stub(engines, 'mnn', [line('hello', 10)]);
        const recognition = await ocr.recognize('/page.jpg', { languages: ['fr'] });
        expect(vision.map((attempt) => attempt.codes)).toEqual([['fr-FR'], []]);
        expect(recognition.engine).toBe('mnn');
        expect(recognition.reports.map((report) => [report.attempt.engine, report.lines])).toEqual([
            ['vision', 0],
            ['vision', 0],
            ['mnn', 1]
        ]);
    });

    it('goes to the next round when an engine throws, and keeps the error in the reports', async () => {
        const { engines, ocr } = createOcr({ visionLanguages: ['fr-FR'] });
        stub(engines, 'vision', new Error('vision crashed'));
        stub(engines, 'mnn', [line('hello', 10)]);
        const recognition = await ocr.recognize('/page.jpg', { languages: ['fr'] });
        expect(recognition.engine).toBe('mnn');
        expect(recognition.reports[0]).toMatchObject({ error: 'vision crashed', lines: 0 });
    });

    it('throws when every attempt failed', async () => {
        const { engines, ocr } = createOcr();
        stub(engines, 'mnn', new Error('cannot load the models'));
        const failure = await ocr.recognize('/page.jpg', { languages: ['fr'] }).catch((error: unknown) => error);
        expect(failure).toBeInstanceOf(OcrFailedError);
        expect(failure).toMatchObject({ reports: [{ error: 'cannot load the models' }] });
    });

    it('throws with the models to download when nothing can run', async () => {
        const { ocr } = createOcr({ installedModels: [] });
        const failure = await ocr.recognize('/page.jpg', { languages: ['ru'] }).catch((error: unknown) => error);
        expect(failure).toBeInstanceOf(OcrUnavailableError);
        expect(failure).toMatchObject({ plan: { proposals: { models: [{ id: 'cyrillic_PP-OCRv5_rec_mobile' }] } } });
    });

    it('returns an empty result with a suggestion when a large image has no text for the installed models', async () => {
        const { engines, ocr } = createOcr();
        stub(engines, 'mnn', []);
        const recognition = await ocr.recognize('/page.jpg', { languages: ['fr', 'ru'] });
        expect(recognition.lines).toEqual([]);
        expect(recognition.imageWidth).toBe(3000);
        expect(recognition.suggestion?.models.map((model) => model.id)).toEqual(['cyrillic_PP-OCRv5_rec_mobile']);
    });

    it('keeps the empty result when a later round fails', async () => {
        const { engines, ocr } = createOcr({ tesseractData: ['fra'] });
        stub(engines, 'mnn', []);
        stub(engines, 'tesseract', new Error('no data'));
        const recognition = await ocr.recognize('/page.jpg', { languages: ['fr'] });
        expect(recognition.lines).toEqual([]);
        expect(recognition.reports.map((report) => report.error)).toEqual([undefined, 'no data']);
    });

    it('merges the attempts of a round: the best of the lines on the same spot, in reading order', async () => {
        const { engines, ocr } = createOcr({ installedModels: [TINY, 'cyrillic_PP-OCRv5_rec_mobile'] });
        stub(engines, 'mnn', (attempt) => (attempt.model === TINY ? [line('bonjour', 100, 0.8), line('xxx', 50, 0.4, 600)] : [line('здравствуйте', 52, 0.95, 600), line('привет', 300, 0.9)]));
        const recognition = await ocr.recognize('/page.jpg', { languages: ['fr', 'ru'] });
        expect(recognition.lines.map((found) => found.text)).toEqual(['здравствуйте', 'bonjour', 'привет']);
        expect(recognition.reports).toHaveLength(2);
        expect(recognition.durationMs).toBe(20);
    });

    it('keeps the line of a preferred attempt over the other lines on the same spot, whatever the confidence', async () => {
        const { engines, ocr } = createOcr({ tesseractData: ['vie'] });
        stub(engines, 'mnn', [line('Viet Nam', 100, 0.99), line('Hello', 300, 0.9)]);
        stub(engines, 'tesseract', [line('Việt Nam', 100, 0.8)]);
        const recognition = await ocr.recognize('/page.jpg', { languages: ['en', 'vi'] });
        expect(recognition.lines.map((found) => found.text)).toEqual(['Việt Nam', 'Hello']);
    });

    it('gives the progress of the attempts to the engines', async () => {
        const { engines, ocr } = createOcr();
        const seen: unknown[] = [];
        const engine = engines.find((candidate) => candidate.name === 'mnn');
        engine.run = async (_image, _attempt, onProgress) => {
            seen.push(onProgress);
            return result('mnn', [line('hello', 10)]);
        };
        const onProgress = () => undefined;
        await ocr.recognize('/page.jpg', { languages: ['en'], onProgress });
        expect(seen).toEqual([onProgress]);
    });

    it('plans with the languages Vision reads on the device', () => {
        const { ocr } = createOcr({ visionLanguages: ['ja-JP'] });
        const plan = ocr.plan(['ja', 'ko']);
        expect(plan.rounds[0]).toEqual([{ engine: 'vision', languages: ['ja'], codes: ['ja-JP'] }]);
        expect(plan.proposals.models.map((model) => model.id)).toEqual(['korean_PP-OCRv5_rec_mobile']);
    });
});

describe('Ocr with Tesseract only', () => {
    function createForcedOcr(environment: TestEnvironment = {}) {
        const engines = createTestEngines({ installedModels: [TINY], visionLanguages: ['fr-FR'], ...environment });
        const forced = { value: true };
        return { engines, forced, ocr: new Ocr(engines, { tesseractOnly: () => forced.value }) };
    }

    it('runs Tesseract alone, even when another engine reads the language', async () => {
        const { engines, ocr } = createForcedOcr({ tesseractData: ['fra'] });
        const vision = stub(engines, 'vision', [line('vision', 10)]);
        const mnn = stub(engines, 'mnn', [line('model', 10)]);
        stub(engines, 'tesseract', [line('tesseract', 10)]);
        const recognition = await ocr.recognize('/page.jpg', { languages: ['fr'] });
        expect(recognition.engine).toBe('tesseract');
        expect(vision).toEqual([]);
        expect(mnn).toEqual([]);
    });

    it('proposes the traineddata, not the models, when it is missing', () => {
        const { ocr } = createForcedOcr();
        const { proposals } = ocr.plan(['fr', 'ja']);
        expect(proposals.models).toEqual([]);
        expect(proposals.tessdata.map((proposal) => proposal.name)).toEqual(['fra', 'jpn']);
    });

    it('has no round without the traineddata', async () => {
        const { ocr } = createForcedOcr();
        await expect(ocr.recognize('/page.jpg', { languages: ['fr'] })).rejects.toBeInstanceOf(OcrUnavailableError);
    });

    it('goes back to the engines of the platform when it is switched off', () => {
        const { forced, ocr } = createForcedOcr({ tesseractData: ['fra'] });
        forced.value = false;
        expect(ocr.plan(['fr']).rounds[0][0].engine).toBe('vision');
    });

    it('keeps the traineddata of the languages the other engines read', () => {
        const { forced, ocr } = createForcedOcr();
        expect(ocr.isTesseractDataUseful('fra')).toBe(true);
        forced.value = false;
        expect(ocr.isTesseractDataUseful('fra')).toBe(false);
    });
});
