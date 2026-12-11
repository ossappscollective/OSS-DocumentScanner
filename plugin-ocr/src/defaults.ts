import { engineFactories } from './engines';
import { MnnEngine } from './engines/mnn/engine';
import type { MnnCreateOptions } from './engines/mnn/create';
import type { TesseractCreateOptions } from './engines/tesseract/create';
import { Ocr } from './recognize';
import type { OcrOptions } from './recognize';
import type { OcrEngine } from './types';

export type DefaultOcrOptions = MnnCreateOptions & TesseractCreateOptions & OcrOptions;

/** creates an engine of the platform, see src/engines/index.<platform>.ts */
export type EngineFactory = (options: DefaultOcrOptions) => OcrEngine;

/** the facade over the engines of the platform, and the store of the MNN models */
export function createDefaultOcr(options: DefaultOcrOptions) {
    const engines = engineFactories.map((factory) => factory(options));
    const mnn = engines.find((engine) => engine instanceof MnnEngine);
    if (!mnn) {
        throw new Error('the platform has no MNN engine');
    }
    return { ocr: new Ocr(engines, options), store: mnn.store };
}
