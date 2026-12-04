import { describe, expect, it } from 'vitest';
import { VisionEngine } from './engine';
import type { VisionBridge } from './engine';
import type { OcrAttempt } from '../../types';

function createVisionEngine(lineCount = 2) {
    const calls: { image: unknown; languages: string[] }[] = [];
    let clock = 0;
    const bridge: VisionBridge = {
        supportedLanguages: () => ['fr-FR'],
        async recognize(image, languages) {
            calls.push({ image, languages });
            clock += 40;
            return {
                imageWidth: 1200,
                imageHeight: 1600,
                lines: Array.from({ length: lineCount }, (_, index) => ({
                    text: `line ${index}`,
                    confidence: 1,
                    quad: [
                        [0, index * 20],
                        [100, index * 20],
                        [100, index * 20 + 18],
                        [0, index * 20 + 18]
                    ],
                    box: { x: 0, y: index * 20, width: 100, height: 18 }
                }))
            };
        }
    };
    return { engine: new VisionEngine(bridge, () => clock), calls };
}

describe('VisionEngine', () => {
    it('gives the Vision tags of the attempt to the bridge, and maps the result', async () => {
        const { calls, engine } = createVisionEngine();
        const attempt: OcrAttempt = { engine: 'vision', languages: ['fr', 'en'], codes: ['fr-FR', 'en-US'] };
        const result = await engine.run('/page.jpg', attempt);
        expect(calls).toEqual([{ image: '/page.jpg', languages: ['fr-FR', 'en-US'] }]);
        expect(result).toMatchObject({ engine: 'vision', model: 'fr-FR+en-US', imageWidth: 1200, imageHeight: 1600, durationMs: 40, rotation: 0 });
        expect(result.lines.map((line) => line.text)).toEqual(['line 0', 'line 1']);
    });

    it('lets Vision detect the language when the attempt has none', async () => {
        const { calls, engine } = createVisionEngine();
        const result = await engine.run('/page.jpg', { engine: 'vision', languages: [], codes: [] });
        expect(calls[0].languages).toEqual([]);
        expect(result.model).toBe('auto');
    });

    it('gives no line when Vision finds none', async () => {
        const { engine } = createVisionEngine(0);
        expect((await engine.run('/page.jpg', { engine: 'vision', languages: ['fr'], codes: ['fr-FR'] })).lines).toEqual([]);
    });
});
