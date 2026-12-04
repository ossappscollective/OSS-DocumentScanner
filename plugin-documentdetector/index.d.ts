import { Color } from '@nativescript/core';

export * from './index.android';

export type QuadPoint = [number, number];
export type Quad = [QuadPoint, QuadPoint, QuadPoint, QuadPoint];
export type Quads = Quad[];

export interface LoadImageOptions {
    width?: number;
    height?: number;
    maxWidth?: number;
    maxHeight?: number;
    maxSize?: number;
    resizeThreshold?: number;
    autoRotate?: boolean;
}
export interface OCRData {
    text: string;
    blocks: {
        box: { x: number; y: number; width: number; height: number };
        /** the corners of the text line (top-left, top-right, bottom-right, bottom-left) when it is not axis aligned */
        quad?: [[number, number], [number, number], [number, number], [number, number]];
        text: string;
        confidence: number;
        fontFamily?: string;
        fontWeight?: string;
        fontStyle?: string;
        textDecoration?: string;
        fontSize?: number;
    }[];
    imageWidth: number;
    imageHeight: number;
}

export interface QRCodeSingleData {
    text: string;
    position?: Quad;
    format: string;
    scale?: number;
    /** the width the code is shown with, in mm: automatic when undefined */
    widthMm?: number;
}
export type QRCodeData = QRCodeSingleData[];
export type ColorPaletteData = string[];

export interface DetectQRCodeOptions {
    resizeThreshold?: number;
    rotation?: number;
}

export interface CropOptions extends LoadImageOptions {
    transforms?: string;
    saveInFolder?: string;
    fileName?: string;
    compressFormat?: string;
    compressQuality?: number;
}
export interface CornersOptions extends LoadImageOptions {
    imageRotation?: number;
    borderSize?: number;
    medianBlurValue?: number;
    bilateralFilterValue?: number;
    contoursApproxEpsilonFactor?: number;
    expectedMaxCosine?: number;
    expectedOptimalMaxCosine?: number;
    expectedAreaFactor?: number;
    areaScaleMinFactor?: number;
    minDistanceFromBorderFactor?: number;
}
export interface CropResult {
    imagePath: string;
    width: number;
    height: number;
}

export interface GenerateColorOptions {
    resizeThreshold?: number;
    colorsFilterDistanceThreshold?: number;
    colorPalette?: number;
    nbColors?: number;
}

export interface GenerateQRCodeOptions {
    margin?: number;
    color?: string | Color;
    fallbackColor?: string | Color;
}
export interface PDFImportOptions extends LoadImageOptions {
    importPDFImages?: boolean;
    compressFormat?: string;
    compressQuality?: number;
}
