import { describe, expect, it } from 'vitest';
import { MnnEngine } from './engine';
import type { MnnFiles, MnnRuntime } from './engine';
import type { OcrAttempt } from '../../types';

const TINY = 'multi_PP-OCRv6_rec_tiny';
const CYRILLIC = 'cyrillic_PP-OCRv5_rec_mobile';

const mnnAttempt = (model: string): OcrAttempt => ({ engine: 'mnn', languages: [], codes: [], model });

function createMnnEngine(installed: string[] = [TINY, CYRILLIC]) {
    const created: MnnFiles[] = [];
    const destroyed: string[] = [];
    let clock = 0;
    const engine = new MnnEngine({
        store: {
            list: () => installed,
            paths: (model) => (installed.includes(model) ? { det: `/models/${model}/det`, rec: `/models/${model}/rec`, dict: `/models/${model}/dict` } : undefined)
        },
        create(files) {
            created.push(files);
            const runtime: MnnRuntime = {
                async recognize() {
                    clock += 25;
                    return {
                        lines: [
                            {
                                text: files.recModelPath,
                                confidence: 0.9,
                                quad: [
                                    [1, 2],
                                    [11, 2],
                                    [11, 12],
                                    [1, 12]
                                ],
                                box: { x: 1, y: 2, width: 10, height: 10 }
                            }
                        ],
                        imageWidth: 800,
                        imageHeight: 600,
                        rotation: 90
                    };
                },
                destroy() {
                    destroyed.push(files.recModelPath);
                }
            };
            return runtime;
        },
        now: () => clock
    });
    return { engine, created, destroyed };
}

describe('MnnEngine', () => {
    it('loads the files of the recognizer and maps the result', async () => {
        const { created, engine } = createMnnEngine();
        const result = await engine.run('/page.jpg', mnnAttempt(TINY));
        expect(created).toEqual([{ detModelPath: `/models/${TINY}/det`, recModelPath: `/models/${TINY}/rec`, dictPath: `/models/${TINY}/dict` }]);
        expect(result).toMatchObject({ engine: 'mnn', model: TINY, imageWidth: 800, imageHeight: 600, rotation: 90, durationMs: 25 });
        expect(result.lines).toHaveLength(1);
    });

    it('keeps the loaded models for the next images, one instance per recognizer', async () => {
        const { created, engine } = createMnnEngine();
        await engine.run('/a.jpg', mnnAttempt(TINY));
        await engine.run('/b.jpg', mnnAttempt(TINY));
        expect(created).toHaveLength(1);
        await engine.run('/b.jpg', mnnAttempt(CYRILLIC));
        expect(created).toHaveLength(2);
    });

    it('frees one recognizer or all of them, and loads again when needed', async () => {
        const { created, destroyed, engine } = createMnnEngine();
        await engine.run('/a.jpg', mnnAttempt(TINY));
        await engine.run('/a.jpg', mnnAttempt(CYRILLIC));
        engine.free(TINY);
        expect(destroyed).toEqual([`/models/${TINY}/rec`]);
        await engine.run('/a.jpg', mnnAttempt(TINY));
        expect(created).toHaveLength(3);
        engine.free();
        expect(destroyed).toHaveLength(3);
        engine.free();
        expect(destroyed).toHaveLength(3);
    });

    it('rejects a recognizer that is not installed, or an mnnAttempt without one', async () => {
        const { created, engine } = createMnnEngine([]);
        await expect(engine.run('/a.jpg', mnnAttempt(TINY))).rejects.toThrow(/not installed/);
        await expect(engine.run('/a.jpg', { engine: 'mnn', languages: [], codes: [] })).rejects.toThrow(/no model/);
        expect(created).toHaveLength(0);
    });

    it('does not keep an instance that failed to load', async () => {
        let failures = 1;
        const engine = new MnnEngine({
            store: { list: () => [TINY], paths: () => ({ det: 'det', rec: 'rec', dict: 'dict' }) },
            create() {
                if (failures-- > 0) {
                    throw new Error('cannot load the models');
                }
                return { recognize: async () => ({ lines: [], imageWidth: 1, imageHeight: 1, rotation: 0 }), destroy: () => undefined };
            }
        });
        await expect(engine.run('/a.jpg', mnnAttempt(TINY))).rejects.toThrow('cannot load the models');
        await expect(engine.run('/a.jpg', mnnAttempt(TINY))).resolves.toMatchObject({ engine: 'mnn' });
    });
});
