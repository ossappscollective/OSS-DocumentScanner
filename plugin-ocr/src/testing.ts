import { MnnEngine } from './engines/mnn/engine';
import type { Quality } from './engines/mnn/models';
import { TesseractEngine } from './engines/tesseract/engine';
import { VisionEngine } from './engines/vision/engine';
import type { OcrEngine } from './types';

export interface TestEnvironment {
    installedModels?: string[];
    tesseractData?: string[];
    /** given: Vision is there (iOS) */
    visionLanguages?: string[];
    quality?: Quality;
}

const unavailable = () => Promise.reject(new Error('not available in the tests'));

/** the engines of the platform with a state that the test gives: they can plan, a test stubs what they run */
export function createTestEngines({ installedModels = [], quality, tesseractData = [], visionLanguages }: TestEnvironment = {}): OcrEngine[] {
    return [
        ...(visionLanguages ? [new VisionEngine({ supportedLanguages: () => visionLanguages, recognize: unavailable })] : []),
        new MnnEngine({ store: { list: () => installedModels, paths: () => undefined }, create: () => ({ recognize: unavailable, destroy: () => undefined }), quality: () => quality ?? 'fast' }),
        new TesseractEngine({ fromFile: unavailable, fromImage: unavailable, dataPath: () => '', installedData: () => tesseractData })
    ];
}
