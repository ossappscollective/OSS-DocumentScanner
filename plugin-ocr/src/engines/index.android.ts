import type { EngineFactory } from '../defaults';
import { createMnnEngine } from './mnn';
import { createTesseractEngine } from './tesseract';

/** the engines of Android: the order is the one of the attempts of a round */
export const engineFactories: EngineFactory[] = [createMnnEngine, createTesseractEngine];
