import { describe, expect, it } from 'vitest';
import { TesseractEngine } from './engine';
import type { TesseractData, TesseractOptions } from './engine';
import type { OcrAttempt } from '../../types';

const tesseractAttempt: OcrAttempt = { engine: 'tesseract', languages: ['fr', 'en'], codes: ['fra', 'eng'] };

const data: TesseractData = {
    imageWidth: 1000,
    imageHeight: 2000,
    blocks: [
        { box: { x: 10, y: 20, width: 300, height: 40 }, text: 'Bonjour le monde', confidence: 91.5 },
        { box: { x: 10, y: 80, width: 300, height: 40 }, text: '  ', confidence: 10 },
        { box: { x: 10, y: 140, width: 100, height: 30 }, text: 'Merci', confidence: 50 }
    ]
};

function createTesseractEngine(result: TesseractData | null = data) {
    const calls: { source: unknown; options: TesseractOptions }[] = [];
    let clock = 0;
    const engine = new TesseractEngine({
        async fromFile(path, options, onProgress) {
            calls.push({ source: path, options });
            onProgress?.(50);
            clock += 70;
            return result;
        },
        async fromImage(image, options) {
            calls.push({ source: image, options });
            clock += 70;
            return result;
        },
        dataPath: () => '/tessdata/best',
        installedData: () => [],
        now: () => clock
    });
    return { engine, calls };
}

describe('TesseractEngine', () => {
    it('gives the progress of Tesseract', async () => {
        const { engine } = createTesseractEngine();
        const progresses: number[] = [];
        await engine.run('/page.jpg', tesseractAttempt, (progress) => progresses.push(progress));
        expect(progresses).toEqual([50]);
    });

    it('runs the traineddata of the tesseractAttempt on a file, with the options of the app', async () => {
        const { calls, engine } = createTesseractEngine();
        await engine.run('/page.jpg', tesseractAttempt);
        expect(calls).toEqual([{ source: '/page.jpg', options: { dataPath: '/tessdata/best', language: 'fra+eng', detectContours: 0, iteratorLevel: 2, trim: false } }]);
    });

    it('maps the text lines: a quad from the box, a confidence from 0 to 1, no empty text', async () => {
        const { engine } = createTesseractEngine();
        const result = await engine.run('/page.jpg', tesseractAttempt);
        expect(result).toMatchObject({ engine: 'tesseract', model: 'fra+eng', imageWidth: 1000, imageHeight: 2000, durationMs: 70, rotation: 0 });
        expect(result.lines.map((line) => [line.text, line.confidence])).toEqual([
            ['Bonjour le monde', 0.915],
            ['Merci', 0.5]
        ]);
        expect(result.lines[0].box).toEqual({ x: 10, y: 20, width: 300, height: 40 });
        expect(result.lines[0].quad).toEqual([
            [10, 20],
            [310, 20],
            [310, 60],
            [10, 60]
        ]);
    });

    it('gives an empty result when Tesseract finds nothing', async () => {
        const { engine } = createTesseractEngine(null);
        expect(await engine.run('/page.jpg', tesseractAttempt)).toMatchObject({ lines: [], imageWidth: 0, imageHeight: 0 });
    });
});
