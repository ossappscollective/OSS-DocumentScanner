import { HttpsRequestOptions, cancelRequest, request } from '@nativescript-community/https';
import { ApplicationSettings, File, Folder, Observable, Utils, getFileAccess, knownFolders, path } from '@nativescript/core';
import { HTTPError, NoNetworkError } from '@akylas/nativescript-app-utils/error';
import { ocrDocumentFromFile } from 'plugin-nativeprocessor';
import type { OCRDocument } from '~/models/OCRDocument';
import { handleRequestResponseError, networkService, wrapNativeHttpException } from '~/services/api';
import { OCR_ITERATOR_LEVEL } from '~/utils/constants';

export const OCRLanguages = {
    afr: 'Afrikaans',
    amh: 'Amharic',
    ara: 'Arabic',
    asm: 'Assamese',
    aze: 'Azerbaijani',
    aze_cyrl: 'Azerbaijani-Cyrillic',
    bel: 'Belarusian',
    ben: 'Bengali',
    bod: 'Tibetan',
    bos: 'Bosnian',
    bul: 'Bulgarian',
    cat: 'Catalan;Valencian',
    ceb: 'Cebuano',
    ces: 'Czech',
    chi_sim: 'Chinese-Simplified',
    chi_sim_vert: 'Chinese-Simplified-Vertical',
    chi_tra: 'Chinese-Traditional',
    chi_tra_vert: 'Chinese-Traditional-Vertical',
    chr: 'Cherokee',
    cos: 'Corsican',
    cym: 'Welsh',
    dan: 'Danish',
    dan_frak: 'Danish Fraktur',
    deu: 'German',
    deu_frak: 'German Fraktur',
    div: 'Dhivehi; Divehi; Maldivian',
    dzo: 'Dzongkha',
    ell: 'Greek,Modern(1453-)',
    eng: 'English',
    enm: 'English,Modern(1453-)',
    epo: 'Esperanto',
    eqo: 'equation',
    est: 'Estonian',
    eus: 'Basque',
    fao: 'Faroese',
    fas: 'Persian',
    fil: 'Filipino:Pilipino',
    fin: 'Finnish',
    fra: 'French',
    frk: 'Frankish',
    frm: 'French,Middle(ca.1400-1600)',
    fry: 'Westtern Frisian',
    gla: 'Scottish Gaelic; Gaelic',
    gle: 'Irish',
    glg: 'Galician',
    grc: 'Greek,Ancient(-1453)',
    guj: 'Gujarati',
    hat: 'Haitian;Haitian Creole',
    heb: 'Hebrew',
    hin: 'Hindi',
    hrv: 'Croatian',
    hun: 'Hungarian',
    hye: 'Armenian',
    iku: 'Inuktitut',
    ind: 'Indonesian',
    isl: 'Icelandic',
    ita: 'Italian',
    ita_old: 'Italian-old',
    jav: 'Javanese',
    jpn: 'Japanese',
    jpn_vert: 'Japanese (vertical)',
    kan: 'Kannada',
    kat: 'Georgian',
    kat_old: 'Georgian-old',
    kaz: 'Kazakh',
    khm: 'Central Khmer',
    kir: 'Kirghiz; Kyrgyz',
    kmr: 'Northern Kurdish',
    kor: 'Korean',
    kor_vert: 'Korean (vertical)',
    kur: 'Kurdish',
    lao: 'Lao',
    lat: 'Latin',
    lav: 'Latvian',
    lit: 'Lithuanian',
    ltz: 'Luxembourgish; Letzeburgesch',
    mal: 'Malayalam',
    mar: 'Marathi',
    mkd: 'Macedonian',
    mlt: 'Maltese',
    mon: 'Mongolian',
    mri: 'Maori',
    msa: 'Malay',
    mya: 'Burmese',
    nep: 'Nepali',
    nld: 'Dutch; Flemish',
    nor: 'Norwegian',
    oci: 'Occitan (post 1500)',
    ori: 'Oriya',
    osd: 'OSD',
    pan: 'Panjabi;',
    'pdf.ttf': 'PDF',
    pol: 'Polish',
    por: 'Portuguese',
    pus: 'Pushto;',
    que: 'Quechua',
    ron: 'Romanian;Moldavian;Moldovan',
    rus: 'Russian',
    san: 'Sanskrit',
    sin: 'Sinhala; Sinhalese',
    slk: 'Slovak',
    slk_frak: 'Slovak Fraktur',
    slv: 'Slovenian',
    snd: 'Sindhi',
    spa: 'Spanish;Castilian',
    spa_old: 'Spanish; Castilian-Old',
    sqi: 'Albanian',
    srp: 'Serbian',
    srp_latn: 'Serbian-Latin',
    sun: 'Sundanese',
    swa: 'Swahili',
    swe: 'Swedish',
    syr: 'Syriac',
    tam: 'Tamil',
    tat: 'Tatar',
    tel: 'Telugu',
    tgk: 'Tajik',
    tgl: 'Tagalog',
    tha: 'Thai',
    tir: 'Tigrinya',
    ton: 'Tonga (Tonga Islands)',
    tur: 'Turkish',
    uig: 'Uighur;;Uyghur',
    ukr: 'Ukrainian',
    urd: 'Urdu',
    uzb: 'Uzbek',
    uzb_cyrl: 'Uzbek-Cyrillic',
    vie: 'Vietnamese',
    yid: 'Yiddish',
    yor: 'Yoruba'
};

const TAG = 'OCRService';
const DOWNLOAD_TAG = 'ocr_model_download';
// a lost connection or a timeout is retried: the https plugin goes on after the bytes already downloaded
const DOWNLOAD_ATTEMPTS = 5;
const DOWNLOAD_RETRY_DELAY = 2000;
const DOWNLOAD_TIMEOUT = 30;

export class OCRService extends Observable {
    baseDataPath = ApplicationSettings.getString('tesseract_datapath_base', path.join(knownFolders.documents().path, 'tesseract'));
    currentDataPath: string;
    mLanguages: string;
    mDataType: 'best' | 'standard' | 'fast';
    mDownloadedLanguages: string[] = [];
    async start(defaultLanguage: string) {
        // an empty language was saved when the last one was removed: '+jpn' then
        this.languages = ApplicationSettings.getString('tesseract_languages', defaultLanguage).split('+').filter(Boolean).join('+') || defaultLanguage;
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
        this.currentDataPath = path.join(this.baseDataPath, value);
        this.updateDownloadedLanguages();
    }
    get dataType() {
        return this.mDataType;
    }
    get qualities() {
        return ['standard', 'best', 'fast'];
    }

    get availableLanguages() {
        return Object.keys(OCRLanguages);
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

    async ocrPage({
        dataType,
        document,
        language = this.mLanguages,
        onProgress,
        pageIndex
    }: {
        language?: string;
        document: OCRDocument;
        pageIndex: number;
        onProgress?: (progress: number) => void;
        dataType?: string;
    }) {
        // TODO: do we need to apply colorMatrix to image before doing OCR?
        let dataPath = this.currentDataPath;
        if (dataType) {
            dataPath = path.join(this.baseDataPath, dataType);
        }

        return document.ocrPage({
            dataPath,
            language,
            pageIndex,
            onProgress
        });
    }

    async ocrImage({ dataType, imagePath, language = this.mLanguages, onProgress }: { language?: string; imagePath: string; onProgress?: (progress: number) => void; dataType?: string }) {
        // TODO: do we need to apply colorMatrix to image before doing OCR?
        let dataPath = this.currentDataPath;
        if (dataType) {
            dataPath = path.join(this.baseDataPath, dataType);
        }
        DEV_LOG && console.log('ocrImage', dataPath, language);

        return ocrDocumentFromFile(
            imagePath,
            {
                dataPath,
                language,
                // rotation: page.rotation,
                // oem: 0,
                detectContours: 0,
                iteratorLevel: OCR_ITERATOR_LEVEL,
                trim: false
            },
            onProgress
        );
    }

    async checkOrDownload({
        confirmDownload,
        dataType,
        languages,
        onProgress
    }: {
        dataType: string;
        languages: string;
        onProgress?: (progress: number, remainingSeconds?: number) => Promise<void>;
        confirmDownload?: (toDownload) => Promise<boolean>;
    }) {
        const langArray = languages.split('+').filter(Boolean);
        const toDownload = [];
        const destinationFolder = Folder.fromPath(this.baseDataPath).getFolder(dataType);
        DEV_LOG && console.log('checkOrDownload', dataType, languages);
        for (let index = 0; index < langArray.length; index++) {
            const lang = langArray[index];
            if (!File.exists(path.join(destinationFolder.path, lang + '.traineddata'))) {
                toDownload.push(lang);
            }
        }
        if (toDownload.length) {
            const result = await confirmDownload(toDownload);
            if (result) {
                if (!networkService.connected) {
                    throw new NoNetworkError();
                }
                return this.downloadLanguages({ dataType, langArray: toDownload, onProgress });
            } else {
                return false;
            }
        }
        return true;
    }

    private downloadCancelled = false;
    cancelDownload() {
        this.downloadCancelled = true;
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
        // bytes of the languages already downloaded by this call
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
            // kept by the https plugin next to the partial file it can resume
            const partialStateFile = partialFile + '.resume';
            const resumedBytes = File.exists(partialStateFile) && File.exists(partialFile) ? File.fromPath(partialFile).size : 0;
            const requestParams = {
                url,
                method: 'GET',
                tag: DOWNLOAD_TAG,
                resumeFile: partialFile,
                timeout: DOWNLOAD_TIMEOUT
            } as HttpsRequestOptions;
            // a partial file is only worth keeping when the connection failed
            let keepPartial = false;
            try {
                let currentProgress = 0;
                let contentLength: number;
                for (let attempt = 1; ; attempt++) {
                    try {
                        const result = await request({
                            ...requestParams,
                            progressOnMainThread: false,
                            onProgress(current, total) {
                                // total is -1 when the server sends no content length
                                if (total <= 0) {
                                    return;
                                }
                                const progress = Math.round(((index + current / total) / langArray.length) * 100);
                                if (progress !== currentProgress) {
                                    currentProgress = progress;
                                    const elapsedSeconds = (Date.now() - startTime) / 1000;
                                    // current counts the bytes of the earlier tries too
                                    const downloadedBytes = previousBytes + current - resumedBytes;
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
                        contentLength = result.contentLength;
                        await result.content.toFile(partialFile);
                        break;
                    } catch (error) {
                        // an error status of the server or a cancel is not worth another try
                        keepPartial = !this.downloadCancelled && !(error instanceof HTTPError);
                        if (!keepPartial || !networkService.connected || attempt >= DOWNLOAD_ATTEMPTS) {
                            throw error;
                        }
                        await new Promise((resolve) => setTimeout(resolve, DOWNLOAD_RETRY_DELAY * attempt));
                    }
                }
                keepPartial = false;
                previousBytes += File.fromPath(partialFile).size - resumedBytes;
                if (contentLength > 0 && File.fromPath(partialFile).size !== contentLength) {
                    throw new Error(`incomplete download of ${lang}: ${File.fromPath(partialFile).size}/${contentLength} bytes`);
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
                if (this.downloadCancelled || !keepPartial) {
                    for (const leftover of [partialFile, partialStateFile]) {
                        if (File.exists(leftover)) {
                            File.fromPath(leftover).remove();
                        }
                    }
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
