import { Folder } from '@nativescript/core';
import { ocrDocument, ocrDocumentFromFile } from 'plugin-tesseract';
import { TesseractEngine } from './engine';

const TRAINEDDATA_EXTENSION = '.traineddata';

export interface TesseractCreateOptions {
    /** the folder with the Tesseract traineddata in use, like OCRService.currentDataPath */
    tesseractDataPath: () => string;
}

export function createTesseractEngine({ tesseractDataPath }: TesseractCreateOptions) {
    return new TesseractEngine({
        fromFile: ocrDocumentFromFile,
        fromImage: ocrDocument,
        dataPath: tesseractDataPath,
        installedData() {
            const folder = tesseractDataPath();
            if (!Folder.exists(folder)) {
                return [];
            }
            return Folder.fromPath(folder)
                .getEntitiesSync()
                .filter((entity) => entity.name.endsWith(TRAINEDDATA_EXTENSION))
                .map((entity) => entity.name.slice(0, -TRAINEDDATA_EXTENSION.length));
        }
    });
}
