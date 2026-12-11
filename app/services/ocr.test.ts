import { cancelRequest, request } from '@nativescript-community/https';
import { ApplicationSettings, File, getFileAccess } from '@nativescript/core';
import { createDefaultOcr } from 'plugin-ocr';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { OCRService, ocrService, toOCRData } from './ocr';

const DESTINATION = '/docs/tesseract/best/jpn.traineddata';
const PARTIAL = '/docs/tesseract/tmp/best_jpn.traineddata';

let downloadPath: string;

function writeFile(filePath: string, size: number) {
    downloadPath = filePath;
    File.fromPath(filePath).writeSync(new Uint8Array(size));
}

function mockResponse({
    contentLength,
    statusCode = 200,
    totalReported = contentLength,
    writtenSize = contentLength
}: {
    contentLength: number;
    statusCode?: number;
    totalReported?: number;
    writtenSize?: number;
}) {
    vi.mocked(request).mockImplementation((async (options) => {
        options.onProgress?.(0, totalReported);
        options.onProgress?.(500, totalReported);
        return {
            statusCode,
            contentLength,
            content: {
                toFile: async (filePath: string) => {
                    writeFile(filePath, writtenSize);
                },
                toJSONAsync: async () => {
                    throw new Error('not json');
                },
                toStringAsync: async () => 'Not Found'
            }
        };
    }) as any);
}

async function download(onProgress?: (progress: number, remainingSeconds?: number) => void) {
    const progresses: number[] = [];
    const promise = ocrService.downloadLanguages({
        dataType: 'best',
        langArray: ['jpn'],
        onProgress: async (progress, remainingSeconds) => {
            progresses.push(progress);
            onProgress?.(progress, remainingSeconds);
        }
    });
    return { progresses, promise };
}

describe('OCRService.downloadLanguages', () => {
    beforeEach(() => {
        ocrService.mDataType = 'best';
        ocrService.mDownloadedLanguages = [];
    });

    it('stores the model at its final path once fully downloaded', async () => {
        mockResponse({ contentLength: 1000 });
        const { progresses, promise } = await download();
        await promise;
        expect(File.fromPath(DESTINATION).size).toBe(1000);
        expect(ocrService.mDownloadedLanguages).toContain('jpn');
        expect(progresses[progresses.length - 1]).toBe(100);
    });

    it('never reports a negative progress when the server sends no content length', async () => {
        mockResponse({ contentLength: -1, totalReported: -1, writtenSize: 1000 });
        const { progresses, promise } = await download();
        await promise;
        expect(progresses.every((progress) => progress >= 0)).toBe(true);
    });

    it('rejects and keeps no file when the server answers with an error status', async () => {
        mockResponse({ contentLength: 9, statusCode: 404, writtenSize: 9 });
        const { promise } = await download();
        await expect(promise).rejects.toThrow();
        expect(File.exists(DESTINATION)).toBe(false);
        expect(File.exists(downloadPath)).toBe(false);
        expect(ocrService.mDownloadedLanguages).not.toContain('jpn');
    });

    it('rejects and keeps no file when the download is shorter than announced', async () => {
        mockResponse({ contentLength: 1000, writtenSize: 400 });
        const { promise } = await download();
        await expect(promise).rejects.toThrow();
        expect(File.exists(DESTINATION)).toBe(false);
        expect(File.exists(downloadPath)).toBe(false);
        expect(ocrService.mDownloadedLanguages).not.toContain('jpn');
    });

    it('rejects and keeps no file when the file cannot be moved to its final path', async () => {
        mockResponse({ contentLength: 1000 });
        vi.mocked(getFileAccess).mockReturnValueOnce({ rename: (_path: string, _newPath: string, onError: (error: Error) => void) => onError(new Error('move failed')) } as unknown as ReturnType<
            typeof getFileAccess
        >);
        const { promise } = await download();
        await expect(promise).rejects.toThrow();
        expect(File.exists(DESTINATION)).toBe(false);
        expect(File.exists(downloadPath)).toBe(false);
        expect(ocrService.mDownloadedLanguages).not.toContain('jpn');
    });

    it('does not expose the model at its final path while it is still downloading', async () => {
        let destinationDuringWrite: boolean;
        vi.mocked(request).mockImplementation((async () => ({
            statusCode: 200,
            contentLength: 1000,
            content: {
                toFile: async (filePath: string) => {
                    writeFile(filePath, 400);
                    destinationDuringWrite = File.exists(DESTINATION);
                    writeFile(filePath, 1000);
                }
            }
        })) as any);
        const { promise } = await download();
        await promise;
        expect(destinationDuringWrite).toBe(false);
    });
});

describe('OCRService installed models', () => {
    beforeEach(() => {
        ocrService.mDataType = 'best';
        ocrService.mDownloadedLanguages = ['jpn', 'eng'];
        ApplicationSettings.setString('tesseract_data_best', JSON.stringify(['jpn', 'eng']));
        ApplicationSettings.setString('tesseract_data_fast', JSON.stringify(['jpn']));
        writeFile('/docs/tesseract/best/jpn.traineddata', 1000);
        writeFile('/docs/tesseract/best/eng.traineddata', 400);
        writeFile('/docs/tesseract/best/notes.txt', 10);
        writeFile('/docs/tesseract/fast/jpn.traineddata', 200);
        writeFile('/docs/tesseract/standard/jpn.traineddata', 300);
    });

    it('lists the models of every quality with their size', () => {
        expect(ocrService.getInstalledModels()).toEqual([
            { dataType: 'standard', language: 'jpn', size: 300, path: '/docs/tesseract/standard/jpn.traineddata' },
            { dataType: 'best', language: 'jpn', size: 1000, path: '/docs/tesseract/best/jpn.traineddata' },
            { dataType: 'best', language: 'eng', size: 400, path: '/docs/tesseract/best/eng.traineddata' },
            { dataType: 'fast', language: 'jpn', size: 200, path: '/docs/tesseract/fast/jpn.traineddata' }
        ]);
    });

    it('deletes the model file and forgets it as downloaded', () => {
        ocrService.deleteModel('best', 'jpn');
        expect(File.exists('/docs/tesseract/best/jpn.traineddata')).toBe(false);
        expect(ocrService.mDownloadedLanguages).toEqual(['eng']);
        expect(JSON.parse(ApplicationSettings.getString('tesseract_data_best'))).toEqual(['eng']);
    });

    it('keeps the models of the other qualities', () => {
        ocrService.deleteModel('fast', 'jpn');
        expect(File.exists('/docs/tesseract/fast/jpn.traineddata')).toBe(false);
        expect(File.exists('/docs/tesseract/best/jpn.traineddata')).toBe(true);
        expect(ocrService.mDownloadedLanguages).toEqual(['jpn', 'eng']);
        expect(JSON.parse(ApplicationSettings.getString('tesseract_data_fast'))).toEqual([]);
    });
});

describe('OCRService languages', () => {
    it('has no language when there is none', () => {
        ocrService.languages = '';
        expect(ocrService.languagesArray).toEqual([]);
    });

    it('adds a language to an empty list without a leading separator', () => {
        ocrService.languages = '';
        ocrService.addLanguages('jpn');
        expect(ocrService.languages).toBe('jpn');
    });

    it('drops the empty language of a saved value', async () => {
        ApplicationSettings.setString('tesseract_languages', '+ja');
        await ocrService.start('en');
        expect(ocrService.languages).toBe('ja');
    });

    it('migrates the Tesseract codes of a saved value to the language ids', async () => {
        ApplicationSettings.setString('tesseract_languages', 'eng+fra+chi_tra');
        await ocrService.start('en');
        expect(ocrService.languages).toBe('en+fr+zh-Hant');
    });

    it('uses the default language when the saved value is empty', async () => {
        ApplicationSettings.setString('tesseract_languages', '');
        await ocrService.start('fr_FR');
        expect(ocrService.languages).toBe('fr');
    });

    it('stops quietly and keeps no file when cancelled', async () => {
        vi.mocked(request).mockImplementation((async (options) => {
            options.onProgress?.(500, 1000);
            ocrService.cancelDownload();
            writeFile(PARTIAL, 500);
            throw new Error('request cancelled');
        }) as any);
        const { promise } = await download();
        expect(await promise).toBe(false);
        expect(cancelRequest).toHaveBeenCalled();
        expect(File.exists(DESTINATION)).toBe(false);
        expect(File.exists(PARTIAL)).toBe(false);
        expect(ocrService.mDownloadedLanguages).not.toContain('jpn');
    });

    it('estimates the remaining time from the speed of the download', async () => {
        vi.useFakeTimers();
        try {
            vi.mocked(request).mockImplementation((async (options) => {
                vi.advanceTimersByTime(1000);
                options.onProgress?.(250, 1000);
                vi.advanceTimersByTime(1000);
                options.onProgress?.(500, 1000);
                return {
                    statusCode: 200,
                    contentLength: 1000,
                    content: { toFile: async (filePath: string) => writeFile(filePath, 1000) }
                };
            }) as any);
            const remainings: number[] = [];
            const { promise } = await download((_progress, remainingSeconds) => {
                if (remainingSeconds !== undefined) {
                    remainings.push(remainingSeconds);
                }
            });
            await promise;
            // 250 bytes per second: 3 s left after 250 bytes, 2 s after 500
            expect(remainings).toEqual([3, 2]);
        } finally {
            vi.useRealTimers();
        }
    });
});

const QUAD: [[number, number], [number, number], [number, number], [number, number]] = [
    [10, 20],
    [110, 24],
    [109, 44],
    [9, 40]
];
const LINES = [
    { text: 'Hello', confidence: 0.9, quad: QUAD, box: { x: 9, y: 20, width: 101, height: 24 } },
    { text: 'World', confidence: 0.5, quad: QUAD, box: { x: 9, y: 60, width: 101, height: 24 } }
];

describe('toOCRData', () => {
    it('joins the lines in the text and keeps the quad of each block', () => {
        expect(toOCRData({ lines: LINES, imageWidth: 800, imageHeight: 600 })).toEqual({
            text: 'Hello\nWorld',
            blocks: [
                { text: 'Hello', confidence: 90, quad: QUAD, box: LINES[0].box },
                { text: 'World', confidence: 50, quad: QUAD, box: LINES[1].box }
            ],
            imageWidth: 800,
            imageHeight: 600
        });
    });
});

const EMPTY_PROPOSALS = { models: [], tessdata: [], unsupported: [], totalBytes: 0 };

function fakeEngine(proposals = EMPTY_PROPOSALS) {
    const ocr = { plan: vi.fn(() => ({ rounds: [], proposals, unsupported: [] })), recognize: vi.fn(), isTesseractDataUseful: vi.fn((_name: string) => true) };
    const store = { download: vi.fn(async () => undefined), cancel: vi.fn(), list: vi.fn(() => [] as string[]), remove: vi.fn() };
    vi.mocked(createDefaultOcr).mockReturnValue({ ocr, store } as any);
    return { ocr, store };
}

describe('OCRService.ocrPage', () => {
    function documentWithPage() {
        return { pages: [{ imagePath: '/docs/page.jpg', rotation: 0 }], updatePage: vi.fn(async () => undefined) } as any;
    }

    it('reads the page in the languages of the user and saves the data on it', async () => {
        const { ocr } = fakeEngine();
        ocr.recognize.mockResolvedValue({ lines: LINES, imageWidth: 800, imageHeight: 600 });
        const document = documentWithPage();
        const service = new OCRService();
        service.languages = 'fra+eng';
        const { ocrData } = await service.ocrPage({ document, pageIndex: 0 });
        expect(ocr.recognize).toHaveBeenCalledWith('/docs/page.jpg', { languages: ['fra', 'eng'] });
        expect(ocrData.text).toBe('Hello\nWorld');
        expect(document.updatePage).toHaveBeenCalledWith(0, { ocrData }, false, true, true);
    });

    it('gives the progress of the engine, and none of its own', async () => {
        const { ocr } = fakeEngine();
        ocr.recognize.mockImplementation(async (_path, { onProgress }) => {
            onProgress(40);
            return { lines: [], imageWidth: 800, imageHeight: 600 };
        });
        const progresses: number[] = [];
        const service = new OCRService();
        service.languages = 'eng';
        await service.ocrPage({ document: documentWithPage(), pageIndex: 0, onProgress: (progress) => progresses.push(progress) });
        expect(progresses).toEqual([40]);
    });

    it('saves nothing and gives the suggestion when no line is found', async () => {
        const { ocr } = fakeEngine();
        const suggestion = { ...EMPTY_PROPOSALS, models: [{ id: 'multi_PP-OCRv6_rec_small', bytes: 1, languages: ['ja'], reason: 'script' }] };
        ocr.recognize.mockResolvedValue({ lines: [], imageWidth: 800, imageHeight: 600, suggestion });
        const document = documentWithPage();
        const result = await new OCRService().ocrPage({ document, pageIndex: 0, languages: ['jpn'] });
        expect(result).toEqual({ ocrData: undefined, suggestion });
        expect(document.updatePage).not.toHaveBeenCalled();
    });
});

describe('OCRService.recognize', () => {
    it('reads one image at a time and keeps going after a failure', async () => {
        const { ocr } = fakeEngine();
        const running: string[] = [];
        let release: () => void;
        ocr.recognize.mockImplementationOnce(async () => {
            running.push('first start');
            await new Promise<void>((resolve) => (release = resolve));
            running.push('first end');
            throw new Error('failed');
        });
        ocr.recognize.mockImplementationOnce(async () => {
            running.push('second start');
            return { lines: LINES, imageWidth: 800, imageHeight: 600 };
        });
        const service = new OCRService();
        const first = service.recognize('/docs/first.jpg', ['eng']);
        const second = service.recognize('/docs/second.jpg', ['eng']);
        await vi.waitFor(() => expect(running).toEqual(['first start']));
        release();
        await expect(first).rejects.toThrow('failed');
        expect((await second).ocrData.text).toBe('Hello\nWorld');
        expect(running).toEqual(['first start', 'first end', 'second start']);
    });
});

describe('OCRService obsolete models', () => {
    beforeEach(() => {
        ocrService.mDataType = 'best';
        ApplicationSettings.setString('tesseract_data_best', JSON.stringify(['heb', 'eng']));
        writeFile('/docs/tesseract/best/heb.traineddata', 1000);
        writeFile('/docs/tesseract/best/eng.traineddata', 400);
        writeFile('/docs/tesseract/fast/eng.traineddata', 200);
        fakeEngine().ocr.isTesseractDataUseful.mockImplementation((name) => name === 'heb');
    });

    it('lists the traineddata of every quality which no engine reads any more', () => {
        expect(ocrService.getObsoleteModels().map((model) => `${model.dataType}/${model.language}`)).toEqual(['best/eng', 'fast/eng']);
    });

    it('removes them and keeps the others', () => {
        ocrService.removeObsoleteModels();
        expect(File.exists('/docs/tesseract/best/eng.traineddata')).toBe(false);
        expect(File.exists('/docs/tesseract/fast/eng.traineddata')).toBe(false);
        expect(File.exists('/docs/tesseract/best/heb.traineddata')).toBe(true);
        expect(ocrService.getObsoleteModels()).toEqual([]);
    });
});

describe('OCRService quality', () => {
    it('is fast until the user chooses accurate, and is kept', () => {
        const service = new OCRService();
        expect(service.quality).toBe('fast');
        service.quality = 'accurate';
        expect(ApplicationSettings.getString('ocr_quality')).toBe('accurate');
        expect(new OCRService().quality).toBe('accurate');
    });

    it('is read by the engines each time they plan', () => {
        fakeEngine();
        const service = new OCRService();
        service.engine;
        const { quality } = vi.mocked(createDefaultOcr).mock.calls.at(-1)[0];
        expect(quality()).toBe('fast');
        service.quality = 'accurate';
        expect(quality()).toBe('accurate');
    });

    it('asks for Tesseract alone each time they plan, and saves the choice', () => {
        fakeEngine();
        const service = new OCRService();
        service.engine;
        const { tesseractOnly } = vi.mocked(createDefaultOcr).mock.calls.at(-1)[0];
        expect(tesseractOnly()).toBe(false);
        service.tesseractOnly = true;
        expect(tesseractOnly()).toBe(true);
        expect(ApplicationSettings.getBoolean('ocr_tesseract_only', false)).toBe(true);
    });
});

describe('OCRService.cancelDownload', () => {
    it('cancels the model being downloaded and gives false', async () => {
        const { store } = fakeEngine({ models: [{ id: 'multi_PP-OCRv6_rec_tiny', bytes: 1, languages: ['en'], reason: 'default' }], tessdata: [], unsupported: [], totalBytes: 1 });
        const service = new OCRService();
        store.download.mockImplementation(async () => {
            service.cancelDownload();
            throw Object.assign(new Error('cancelled'), { name: 'AbortError' });
        });
        const result = await service.checkOrDownload({ languages: ['eng'], confirmDownload: async () => true });
        expect(store.cancel).toHaveBeenCalledWith('multi_PP-OCRv6_rec_tiny');
        expect(result).toBe(false);
    });

    it('does not start the traineddata when cancelled once the models are done', async () => {
        const { store } = fakeEngine({
            models: [{ id: 'multi_PP-OCRv6_rec_tiny', bytes: 1, languages: ['en'], reason: 'default' }],
            tessdata: [{ name: 'heb', languages: ['he'], reason: 'only' }],
            unsupported: [],
            totalBytes: 1
        });
        const service = new OCRService();
        const downloadLanguages = vi.spyOn(service, 'downloadLanguages').mockResolvedValue(true);
        store.download.mockImplementation(async () => service.cancelDownload());
        const result = await service.checkOrDownload({ languages: ['eng', 'heb'], confirmDownload: async () => true });
        expect(result).toBe(false);
        expect(downloadLanguages).not.toHaveBeenCalled();
    });
});

describe('OCRService.checkOrDownload', () => {
    const PROPOSALS = {
        models: [{ id: 'multi_PP-OCRv6_rec_tiny', bytes: 6000000, languages: ['fr'], reason: 'default' as const }],
        tessdata: [{ name: 'heb', languages: ['he'], reason: 'only' as const }],
        unsupported: [],
        totalBytes: 6000000
    };

    it('needs nothing nor a confirmation when the languages are read', async () => {
        const { ocr } = fakeEngine();
        const confirmDownload = vi.fn();
        expect(await new OCRService().checkOrDownload({ languages: ['fra'], confirmDownload })).toBe(true);
        expect(ocr.plan).toHaveBeenCalledWith(['fra']);
        expect(confirmDownload).not.toHaveBeenCalled();
    });

    it('downloads nothing when the user declines', async () => {
        const { store } = fakeEngine(PROPOSALS);
        const confirmDownload = vi.fn(async () => false);
        expect(await new OCRService().checkOrDownload({ languages: ['fra', 'heb'], confirmDownload })).toBe(false);
        expect(confirmDownload).toHaveBeenCalledWith(PROPOSALS);
        expect(store.download).not.toHaveBeenCalled();
    });

    it('downloads the models then the traineddata when the user accepts', async () => {
        const { store } = fakeEngine(PROPOSALS);
        const service = new OCRService();
        const downloadLanguages = vi.spyOn(service, 'downloadLanguages').mockResolvedValue(undefined);
        const progresses: number[] = [];
        const result = await service.checkOrDownload({ languages: ['fra', 'heb'], confirmDownload: async () => true, onProgress: async (progress) => void progresses.push(progress) });
        expect(result).toBe(true);
        expect(store.download).toHaveBeenCalledWith('multi_PP-OCRv6_rec_tiny', expect.objectContaining({ onProgress: expect.any(Function) }));
        expect(downloadLanguages).toHaveBeenCalledWith(expect.objectContaining({ langArray: ['heb'] }));
        expect(progresses.at(-1)).toBe(100);
    });
});

describe('OCRService.readByVision', () => {
    const VISION = { engine: 'vision' as const, languages: ['fr'], codes: ['fr-FR'] };
    const MNN = { engine: 'mnn' as const, languages: ['he'], codes: [], model: 'multi_PP-OCRv6_rec_tiny' };

    function planRounds(rounds: unknown[][]) {
        const { ocr } = fakeEngine();
        ocr.plan.mockReturnValue({ rounds, proposals: EMPTY_PROPOSALS, unsupported: [] } as any);
    }

    it('is true when the first round only has Vision', () => {
        planRounds([[VISION], [MNN]]);
        expect(new OCRService().readByVision(['fra'])).toBe(true);
    });

    it('is false when another engine has to read some of the languages', () => {
        planRounds([[VISION, MNN]]);
        expect(new OCRService().readByVision(['fra', 'heb'])).toBe(false);
    });

    it('is false when no engine reads the languages', () => {
        planRounds([]);
        expect(new OCRService().readByVision(['fra'])).toBe(false);
    });
});
