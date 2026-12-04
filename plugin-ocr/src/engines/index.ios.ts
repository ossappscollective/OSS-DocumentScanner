import type { EngineFactory } from '../defaults';
import { createMnnEngine } from './mnn';
import { createTesseractEngine } from './tesseract';
import { createVisionEngine } from './vision';

/** the engines of iOS: the order is the one of the attempts of a round */
export const engineFactories: EngineFactory[] = [createVisionEngine, createMnnEngine, createTesseractEngine];
