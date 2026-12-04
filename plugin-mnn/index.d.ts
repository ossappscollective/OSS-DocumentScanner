import { ImageSource } from '@nativescript/core';

export type QuadPoint = [number, number];
export type Quad = [QuadPoint, QuadPoint, QuadPoint, QuadPoint];

export interface MNNOcrOptions {
    /** PP-OCR detection model (.mnn) */
    detModelPath: string;
    /** PP-OCR recognition model (.mnn) */
    recModelPath: string;
    /** one character per line, the model charset is [blank] + lines + [space] */
    dictPath: string;
    /** the image is downscaled so that its longest side is at most this. Default 1920: 960 misses small text on photos */
    detMaxSide?: number;
    /** default 4 */
    threads?: number;
    /** let MNN use fp16 kernels, default false */
    fp16?: boolean;
    /** turn a page lying on its side or upside down before recognizing it, default true. The rotation applied is in the result */
    fixRotation?: boolean;
    binThresh?: number;
    boxThresh?: number;
    unclipRatio?: number;
    /** lines below this mean character probability are dropped, default 0.5 */
    dropScore?: number;
}

export interface MNNOcrLine {
    text: string;
    confidence: number;
    /** top-left, top-right, bottom-right, bottom-left, in pixels of the image given to recognize */
    quad: Quad;
    box: { x: number; y: number; width: number; height: number };
}

export interface MNNOcrResult {
    /** lines in reading order */
    lines: MNNOcrLine[];
    imageWidth: number;
    imageHeight: number;
    detMs: number;
    recMs: number;
    detectedBoxes: number;
    /** degrees clockwise applied to the image to read it upright: 0, 90, 180 or 270 */
    rotation: number;
}

/**
 * Loads the models once, then recognizes images on a background thread.
 * The image is read as is: apply its EXIF orientation before, only the pixels count.
 */
export class MNNOcr {
    /** throws when a model or the dictionary cannot be loaded */
    constructor(options: MNNOcrOptions);
    /** an ImageSource or the path of an image file */
    recognize(image: ImageSource | string): Promise<MNNOcrResult>;
    /** frees the models. The instance cannot be used afterwards */
    destroy(): void;
}
