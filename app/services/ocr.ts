import { HttpsRequestOptions, cancelRequest, request } from '@nativescript-community/https';
import { ApplicationSettings, File, Folder, Observable, Utils, getFileAccess, knownFolders, path } from '@nativescript/core';
import { NoNetworkError } from '@akylas/nativescript-app-utils/error';
import type { OCRData } from 'plugin-documentdetector';
import { MODEL_ENTRIES, allLanguages, createDefaultOcr, normalizeLanguage, normalizeLanguages } from 'plugin-ocr';
import type { OcrResult, Proposals, Quality } from 'plugin-ocr';
import type { OCRDocument } from '~/models/OCRDocument';
import { handleRequestResponseError, networkService, wrapNativeHttpException } from '~/services/api';

const TAG = 'OCRService';
const DOWNLOAD_TAG = 'ocr_model_download';

/** the data of a page: the text, and a block with its quad for each line */
export function toOCRData({ imageHeight, imageWidth, lines }: Pick<OcrResult, 'lines' | 'imageWidth' | 'imageHeight'>): OCRData {
    return {
        text: lines.map((line) => line.text).join('\n'),
        blocks: lines.map(({ box, confidence, quad, text }) => ({ box, quad, text, confidence: Math.round(confidence * 100) })),
        imageWidth,
        imageHeight
    };
}

export interface InstalledTextModel {
    id: string;
    size: number;
}

export class OCRService extends Observable {
    baseDataPath = ApplicationSettings.getString('tesseract_datapath_base', path.join(knownFolders.documents().path, 'tesseract'));
    mLanguages: string;
    mDataType: 'best' | 'standard' | 'fast';
    mDownloadedLanguages: string[] = [];
    private mEngine: ReturnType<typeof createDefaultOcr>;
    /** the models of the engines are not loaded before they are needed */
    get engine() {
        return (this.mEngine ??= createDefaultOcr({ tesseractDataPath: () => this.currentDataPath, quality: () => this.quality, tesseractOnly: () => this.tesseractOnly }));
    }
    /** accurate: the biggest model that reads a language is used, even for Latin (31 MB instead of 6 MB) */
    get quality() {
        return ApplicationSettings.getString('ocr_quality', 'fast') === 'accurate' ? 'accurate' : 'fast';
    }
    set quality(value: Quality) {
        ApplicationSettings.setString('ocr_quality', value);
    }
    /** the user wants Tesseract alone, whatever the other engines read better */
    get tesseractOnly() {
        return ApplicationSettings.getBoolean('ocr_tesseract_only', false);
    }
    set tesseractOnly(value: boolean) {
        ApplicationSettings.setBoolean('ocr_tesseract_only', value);
    }
    /** the Tesseract traineddata, the fallback for the languages no other engine reads */
    get currentDataPath() {
        return path.join(this.baseDataPath, this.mDataType ?? ApplicationSettings.getString('tesseract_datatype', 'best'));
    }
    /** the Tesseract codes saved by older versions are migrated to language ids */
    async start(deviceLanguage: string) {
        const saved = normalizeLanguages(ApplicationSettings.getString('tesseract_languages', '').split('+'));
        this.languages = saved.join('+') || normalizeLanguage(deviceLanguage);
        this.dataType = ApplicationSettings.getString('tesseract_datatype', 'best') as any;
    }

    get downloadedLanguages() {
        return this.mDownloadedLanguages;
    }

    set languages(value) {
        this.mLanguages = value;
        ApplicationSettings.setString('tesseract_languages', value);
    }
    get languages() {
        return this.mLanguages;
    }
    get languagesArray() {
        return this.mLanguages.split('+').filter(Boolean);
    }

    updateDownloadedLanguages() {
        const setting = ApplicationSettings.getString(`tesseract_data_${this.mDataType}`, null);
        if (setting === null) {
            this.mDownloadedLanguages = Folder.fromPath(this.currentDataPath)
                .getEntitiesSync()
                .map((e) => e.name.split('.').slice(0, -1).join('.'));
            ApplicationSettings.setString(`tesseract_data_${this.mDataType}`, JSON.stringify(this.mDownloadedLanguages));
        } else {
            this.mDownloadedLanguages = JSON.parse(setting);
        }
        return this.mDownloadedLanguages;
    }
    getInstalledModels() {
        const extension = '.traineddata';
        return this.qualities.flatMap((dataType) =>
            Folder.fromPath(path.join(this.baseDataPath, dataType))
                .getEntitiesSync()
                .filter((entity) => entity.name.endsWith(extension))
                .map((entity) => ({ dataType, language: entity.name.slice(0, -extension.length), size: File.fromPath(entity.path).size, path: entity.path }))
        );
    }

    /** the traineddata downloaded when Tesseract was the only engine: the models of the other engines read their languages now */
    getObsoleteModels() {
        return this.getInstalledModels().filter((model) => !this.engine.ocr.isTesseractDataUseful(model.language));
    }

    removeObsoleteModels() {
        for (const { dataType, language } of this.getObsoleteModels()) {
            this.deleteModel(dataType, language);
        }
    }

    deleteModel(dataType: string, language: string) {
        const filePath = path.join(this.baseDataPath, dataType, language + '.traineddata');
        if (File.exists(filePath)) {
            File.fromPath(filePath).remove();
        }
        const key = `tesseract_data_${dataType}`;
        const stored = ApplicationSettings.getString(key, null);
        if (stored !== null) {
            ApplicationSettings.setString(key, JSON.stringify((JSON.parse(stored) as string[]).filter((lang) => lang !== language)));
        }
        if (dataType === this.mDataType) {
            this.mDownloadedLanguages = this.mDownloadedLanguages.filter((lang) => lang !== language);
        }
    }

    set dataType(value) {
        this.mDataType = value;
        ApplicationSettings.setString('tesseract_datatype', value);
        this.updateDownloadedLanguages();
    }
    get dataType() {
        return this.mDataType;
    }
    get qualities() {
        return ['standard', 'best', 'fast'];
    }

    get availableLanguages() {
        return allLanguages();
    }

    addLanguages(...languages) {
        const array = this.languagesArray;
        let needsUpdate = false;
        for (let index = 0; index < languages.length; index++) {
            const language = languages[index];
            if (array.indexOf(language) === -1) {
                needsUpdate = true;
                array.push(language);
            }
        }
        if (needsUpdate) {
            this.languages = array.join('+');
        }
    }
    removeLanguages(...languages) {
        const array = this.languagesArray;
        let needsUpdate = false;
        for (let i = 0; i < languages.length; i++) {
            const language = languages[i];
            const index = array.indexOf(language);
            if (index !== -1) {
                needsUpdate = true;
                array.splice(index, 1);
            }
        }
        if (needsUpdate) {
            this.languages = array.join('+');
        }
    }

    /** at least one engine can read the languages of the user */
    canRecognize(languages = this.languagesArray) {
        return this.engine.ocr.plan(languages).rounds.length > 0;
    }

    /** the languages the user has to choose to get them read */
    languagesToSelect() {
        return this.engine.ocr.languagesToSelect();
    }

    /** Vision reads all the languages: no model to download, and the quality has no effect */
    readByVision(languages = this.languagesArray) {
        const [first] = this.engine.ocr.plan(languages).rounds;
        return !!first && first.every((attempt) => attempt.engine === 'vision');
    }

    /** what to download for the languages: nothing when the engines in place read them */
    missingModels(languages = this.languagesArray): Proposals {
        return this.engine.ocr.plan(languages).proposals;
    }

    private recognizing: Promise<unknown> = Promise.resolve();
    /** one image at a time: the engines use all the cores */
    recognize(imagePath: string, languages = this.languagesArray, onProgress?: (progress: number) => void) {
        const result = this.recognizing.then(async () => {
            const recognition = await this.engine.ocr.recognize(imagePath, { languages, onProgress });
            return { ocrData: recognition.lines.length ? toOCRData(recognition) : undefined, suggestion: recognition.suggestion };
        });
        this.recognizing = result.catch(() => undefined);
        return result;
    }

    /**
     * Saves the text of the page on it. `onProgress` is only called when Tesseract reads it: MNN and Vision give no progress.
     * @returns the suggestion (what to download) when a large page had no text
     */
    async ocrPage({
        document,
        languages,
        notify = true,
        onProgress,
        pageIndex
    }: {
        languages?: string[];
        document: OCRDocument;
        pageIndex: number;
        notify?: boolean;
        onProgress?: (progress: number) => void;
    }) {
        const imagePath = document.pages[pageIndex]?.imagePath;
        if (!imagePath) {
            return {};
        }
        const { ocrData, suggestion } = await this.recognize(imagePath, languages, onProgress);
        if (ocrData) {
            await document.updatePage(pageIndex, { ocrData }, false, true, notify);
        }
        return { ocrData, suggestion };
    }

    async ocrImage({ imagePath, languages }: { languages?: string[]; imagePath: string }) {
        return (await this.recognize(imagePath, languages)).ocrData;
    }

    get installedTextModels(): InstalledTextModel[] {
        return this.engine.store.list().map((id) => ({ id, size: MODEL_ENTRIES.find((entry) => entry.id === id)?.bytes ?? 0 }));
    }

    deleteTextModel(id: string) {
        this.engine.store.remove(id);
    }

    /**
     * @returns false when declined or cancelled
     */
    async checkOrDownload({
        confirmDownload,
        languages = this.languagesArray,
        onProgress,
        proposals = this.missingModels(languages)
    }: {
        languages?: string[];
        /** default: what the languages need */
        proposals?: Proposals;
        onProgress?: (progress: number, remainingSeconds?: number) => Promise<void>;
        confirmDownload?: (proposals: Proposals) => Promise<boolean>;
    }) {
        if (!proposals.models.length && !proposals.tessdata.length) {
            return true;
        }
        if (confirmDownload && !(await confirmDownload(proposals))) {
            return false;
        }
        return this.downloadProposals(proposals, onProgress);
    }

    private downloadingModel: string;
    /**
     * @returns false when cancelled
     */
    async downloadProposals({ models, tessdata }: Proposals, onProgress?: (progress: number, remainingSeconds?: number) => Promise<void>) {
        if (!networkService.connected) {
            throw new NoNetworkError();
        }
        const count = models.length + (tessdata.length ? 1 : 0);
        this.downloadCancelled = false;
        try {
            for (let index = 0; index < models.length; index++) {
                this.downloadingModel = models[index].id;
                await this.engine.store.download(models[index].id, {
                    onProgress: (received, total) => onProgress?.(Math.round(((index + received / total) / count) * 100))
                });
            }
        } catch (error) {
            if (error?.name === 'AbortError') {
                return false;
            }
            throw error;
        } finally {
            this.downloadingModel = undefined;
        }
        if (tessdata.length) {
            // downloadLanguages resets the flag
            if (this.downloadCancelled) {
                return false;
            }
            const result = await this.downloadLanguages({
                dataType: this.dataType,
                langArray: tessdata.map((proposal) => proposal.name),
                onProgress: (progress) => onProgress?.(Math.round(((models.length + progress / 100) / count) * 100))
            });
            if (result === false) {
                return false;
            }
        }
        await onProgress?.(100);
        return true;
    }

    private downloadCancelled = false;
    cancelDownload() {
        this.downloadCancelled = true;
        if (this.downloadingModel) {
            this.engine.store.cancel(this.downloadingModel);
        }
        cancelRequest(DOWNLOAD_TAG);
    }

    /**
     * @returns false when cancelled
     */
    async downloadLanguages({ dataType, langArray, onProgress }: { dataType: string; langArray: string[]; onProgress?: (progress: number, remainingSeconds?: number) => Promise<void> }) {
        let downloadURL;
        switch (dataType) {
            case 'best':
                downloadURL = 'https://github.com/tesseract-ocr/tessdata_best/raw/4.0.0/';
                break;
            case 'standard':
                downloadURL = 'https://github.com/tesseract-ocr/tessdata/raw/4.0.0/';
                break;
            default:
                downloadURL = 'https://github.com/tesseract-ocr/tessdata_fast/raw/4.0.0/';
        }
        this.downloadCancelled = false;
        const startTime = Date.now();
        // bytes of the languages already downloaded
        let previousBytes = 0;
        async function updateProgress(progress: number, remainingSeconds?: number) {
            return onProgress?.(progress, remainingSeconds);
        }
        updateProgress(0);
        // TODO: show notification
        for (let index = 0; index < langArray.length; index++) {
            const lang = langArray[index];
            const url = downloadURL + lang + '.traineddata';
            const destinationFolder = Folder.fromPath(this.baseDataPath).getFolder(dataType);
            const destinationFile = path.join(destinationFolder.path, lang + '.traineddata');
            // outside of the scanned data folder, same volume so the final rename is atomic
            const partialFile = path.join(Folder.fromPath(this.baseDataPath).getFolder('tmp').path, `${dataType}_${lang}.traineddata`);
            const requestParams = {
                url,
                method: 'GET',
                tag: DOWNLOAD_TAG
            } as HttpsRequestOptions;
            try {
                let currentProgress = 0;
                const result = await request({
                    ...requestParams,
                    onProgress(current, total) {
                        // total is -1 when the server sends no content length
                        if (total <= 0) {
                            return;
                        }
                        const progress = Math.round(((index + current / total) / langArray.length) * 100);
                        if (progress !== currentProgress) {
                            currentProgress = progress;
                            const elapsedSeconds = (Date.now() - startTime) / 1000;
                            const downloadedBytes = previousBytes + current;
                            // the next languages are expected to weigh as much as the current one
                            const remainingBytes = total - current + (langArray.length - index - 1) * total;
                            const remainingSeconds = elapsedSeconds > 0 && downloadedBytes > 0 ? Math.ceil(remainingBytes / (downloadedBytes / elapsedSeconds)) : undefined;
                            Utils.executeOnMainThread(() => {
                                updateProgress(progress, remainingSeconds);
                            });
                        }
                    }
                });
                await handleRequestResponseError(result, requestParams);
                await result.content.toFile(partialFile);
                previousBytes += File.fromPath(partialFile).size;
                if (result.contentLength > 0 && File.fromPath(partialFile).size !== result.contentLength) {
                    throw new Error(`incomplete download of ${lang}: ${File.fromPath(partialFile).size}/${result.contentLength} bytes`);
                }
                if (File.exists(destinationFile)) {
                    File.fromPath(destinationFile).remove();
                }
                // `File.renameSync` takes a name in the same folder and does nothing on iOS when it fails
                getFileAccess().rename(partialFile, destinationFile, (renameError) => {
                    throw renameError;
                });
                this.mDownloadedLanguages.push(lang);
                ApplicationSettings.setString(`tesseract_data_${this.mDataType}`, JSON.stringify(this.mDownloadedLanguages));
            } catch (error) {
                if (File.exists(partialFile)) {
                    File.fromPath(partialFile).remove();
                }
                if (this.downloadCancelled) {
                    return false;
                }
                throw wrapNativeHttpException(error, requestParams);
            }
        }
        await updateProgress(100);

        this.updateDownloadedLanguages();
    }
}
export const ocrService = new OCRService();
