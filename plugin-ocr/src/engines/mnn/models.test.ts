import manifest from 'plugin-mnn/models/manifest.json';
import { describe, expect, it } from 'vitest';
import { MODEL_BASE_URL, MODEL_ENTRIES, RECOGNIZERS, downloadBytes, modelEntry, withRequirements } from './models';

describe('model catalog', () => {
    it('only holds ids of plugin-mnn/models/manifest.json, with their pinned files', () => {
        expect(MODEL_BASE_URL).toBe(manifest.baseUrl);
        expect(MODEL_BASE_URL.endsWith('/')).toBe(true);
        for (const entry of MODEL_ENTRIES) {
            const spec = Object.entries(manifest.models).find(([id]) => id === entry.id)?.[1];
            expect(spec, entry.id).toBeDefined();
            expect(entry.kind).toBe(spec?.kind);
            expect(entry.files.map((file) => file.path)).toContain(spec?.path);
            for (const file of entry.files) {
                expect(file.bytes).toBeGreaterThan(0);
            }
        }
    });

    it('names every recognizer, for people', () => {
        const names = RECOGNIZERS.map((recognizer) => recognizer.name);
        expect(names.every((name) => name && !name.includes('_PP-OCR'))).toBe(true);
        expect(new Set(names).size).toBe(names.length);
    });

    it('gives every recognizer a detector of the catalog', () => {
        for (const recognizer of RECOGNIZERS) {
            expect(modelEntry(recognizer.id)?.kind, recognizer.id).toBe('rec');
            expect(modelEntry(recognizer.det)?.kind, recognizer.det).toBe('det');
            expect(modelEntry(recognizer.id)?.requires).toEqual([recognizer.det]);
        }
    });

    it('puts the dictionary before the model, so that the model file is the last to land', () => {
        const files = modelEntry('multi_PP-OCRv6_rec_tiny')?.files.map((file) => file.name);
        expect(files).toEqual(['ppocrv6_tiny_dict.txt', 'PP-OCRv6_rec_tiny.mnn']);
    });

    it('counts a detector once', () => {
        const installed = withRequirements(['cyrillic_PP-OCRv5_rec_mobile']);
        expect(installed).toEqual(new Set(['cyrillic_PP-OCRv5_rec_mobile', 'ch_PP-OCRv5_det_mobile']));
        expect(downloadBytes('korean_PP-OCRv5_rec_mobile', installed)).toBe(13440256 + 47451);
        expect(downloadBytes('cyrillic_PP-OCRv5_rec_mobile', installed)).toBe(0);
    });
});
