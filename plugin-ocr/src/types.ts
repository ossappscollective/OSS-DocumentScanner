import type { ImageSource } from '@nativescript/core';
import type { ModelProposal } from './engines/mnn/models';
import type { TessdataProposal } from './engines/tesseract/engine';

export type QuadPoint = [number, number];
/** top-left, top-right, bottom-right, bottom-left, in pixels of the image */
export type Quad = [QuadPoint, QuadPoint, QuadPoint, QuadPoint];

export interface OcrBox {
    x: number;
    y: number;
    width: number;
    height: number;
}

export interface OcrLine {
    text: string;
    /** 0 to 1. Vision only gives 0.3, 0.5 or 1: not comparable with the other engines */
    confidence: number;
    quad: Quad;
    box: OcrBox;
}

export type OcrEngineName = 'vision' | 'mnn' | 'tesseract';

export interface OcrResult {
    engine: OcrEngineName;
    /** MNN: recognizer id, Tesseract: traineddata names, Vision: the languages asked */
    model?: string;
    /** reading order, top to bottom */
    lines: OcrLine[];
    imageWidth: number;
    imageHeight: number;
    durationMs: number;
    /** degrees clockwise applied to read the page upright (MNN only, the quads stay in the image given) */
    rotation: number;
}

/** an image file path or an ImageSource */
export type OcrImage = string | ImageSource;

/** how well an engine reads a language: the language goes to the engine with the highest */
export const AFFINITY = { fallback: 0, fair: 1, good: 2, better: 3, best: 4 } as const;

/** what an engine tells the user to download, for the languages that go to it */
export interface EngineProposals {
    models?: ModelProposal[];
    tessdata?: TessdataProposal[];
}

/**
 * An engine: how it reads an image, and what it says to the planner (see plan.ts). A new engine is registered by adding its factory
 * to the engines of the platform (src/engines/index.<platform>.ts).
 */
export interface OcrEngine {
    readonly name: OcrEngineName;
    /** it comes with the system: nothing to download, and the app has no data of it to clean */
    readonly builtin?: boolean;
    /** `onProgress` (0 to 100) is only called by the engines which know their progress: Tesseract. MNN and Vision give none */
    run(image: OcrImage, attempt: OcrAttempt, onProgress?: (progress: number) => void): Promise<OcrResult>;
    /** how well it reads the language with what is installed now, see AFFINITY. undefined: it does not */
    affinity(language: string): number | undefined;
    /** how well it would read the language once what it needs is downloaded */
    potential(language: string): number | undefined;
    /** the attempts that read these languages, which went to it. With no language: the attempts that read an unknown language */
    attempts(languages: string[]): OcrAttempt[];
    /** what to download so that it reads these languages, which it is the best for */
    propose(languages: string[]): EngineProposals;
    /** it reads the language without the user choosing it */
    readsByDefault?(language: string): boolean;
    /** an attempt that detects the language by itself, run after the one with the languages of the user (Vision) */
    detect?(languages: string[]): OcrAttempt | undefined;
    /** an attempt that reads all of these languages, run when every other attempt found nothing (Tesseract) */
    fallback?(languages: string[]): OcrAttempt | undefined;
}

/** one run of one engine */
export interface OcrAttempt {
    engine: OcrEngineName;
    /** canonical ids of the languages this attempt is in charge of */
    languages: string[];
    /** the codes the engine takes: Vision tags (empty: it detects the language), Tesseract traineddata names */
    codes: string[];
    /** MNN: the recognizer id */
    model?: string;
    /** reads better than the other attempts of its round: its lines win on the same spot, whatever their confidence */
    preferred?: boolean;
}

export interface Proposals {
    models: ModelProposal[];
    /** the app downloads these itself: their size is not known here */
    tessdata: TessdataProposal[];
    /** no engine reads these */
    unsupported: string[];
    totalBytes: number;
}
