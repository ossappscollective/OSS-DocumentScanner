import { cancelRequest, request } from '@nativescript-community/https';
import { ApplicationSettings, File, getFileAccess } from '@nativescript/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { networkService } from '~/services/api';
import { ocrService } from './ocr';

const DESTINATION = '/docs/tesseract/best/jpn.traineddata';
const PARTIAL = '/docs/tesseract/tmp/best_jpn.traineddata';
// kept by the https plugin next to the partial file of a download it can resume
const PARTIAL_STATE = PARTIAL + '.resume';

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
        vi.mocked(request).mockReset();
        networkService.connected = true;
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

    describe('after a failure', () => {
        // a body that stops after `receivedSize` bytes of the partial file, like a lost connection
        function failingBody(receivedSize: number) {
            return async (filePath: string) => {
                writeFile(filePath, receivedSize);
                writeFile(PARTIAL_STATE, 1);
                throw new Error('timeout');
            };
        }

        beforeEach(() => {
            vi.useFakeTimers();
        });

        afterEach(() => {
            vi.useRealTimers();
        });

        it('downloads into a partial file the https plugin can resume', async () => {
            mockResponse({ contentLength: 1000 });
            const { promise } = await download();
            await promise;
            expect(request).toHaveBeenCalledWith(expect.objectContaining({ resumeFile: PARTIAL }));
        });

        it('goes on with the bytes already received instead of starting again', async () => {
            let partialSizeOfSecondTry: number;
            vi.mocked(request)
                .mockImplementationOnce((async () => ({ statusCode: 200, contentLength: 1000, content: { toFile: failingBody(400) } })) as any)
                .mockImplementationOnce((async () => {
                    partialSizeOfSecondTry = File.fromPath(PARTIAL).size;
                    return { statusCode: 206, contentLength: 1000, content: { toFile: async (filePath: string) => writeFile(filePath, 1000) } };
                }) as any);
            const { promise } = await download();
            await vi.runAllTimersAsync();
            await promise;
            expect(request).toHaveBeenCalledTimes(2);
            expect(partialSizeOfSecondTry).toBe(400);
            expect(File.fromPath(DESTINATION).size).toBe(1000);
            expect(ocrService.mDownloadedLanguages).toContain('jpn');
        });

        it('also goes on when the request itself fails', async () => {
            vi.mocked(request)
                .mockImplementationOnce((async () => {
                    throw new Error('timeout');
                }) as any)
                .mockImplementationOnce((async () => ({ statusCode: 200, contentLength: 1000, content: { toFile: async (filePath: string) => writeFile(filePath, 1000) } })) as any);
            const { promise } = await download();
            await vi.runAllTimersAsync();
            await promise;
            expect(request).toHaveBeenCalledTimes(2);
            expect(File.fromPath(DESTINATION).size).toBe(1000);
        });

        it('gives up after several failures but keeps the partial file for the next try', async () => {
            vi.mocked(request).mockImplementation((async () => ({ statusCode: 200, contentLength: 1000, content: { toFile: failingBody(400) } })) as any);
            const { promise } = await download();
            const rejection = expect(promise).rejects.toThrow();
            await vi.runAllTimersAsync();
            await rejection;
            expect(vi.mocked(request).mock.calls.length).toBeGreaterThan(1);
            expect(File.fromPath(PARTIAL).size).toBe(400);
            expect(File.exists(PARTIAL_STATE)).toBe(true);
            expect(File.exists(DESTINATION)).toBe(false);
            expect(ocrService.mDownloadedLanguages).not.toContain('jpn');
        });

        it('does not retry an error status of the server', async () => {
            mockResponse({ contentLength: 9, statusCode: 404, writtenSize: 9 });
            const { promise } = await download();
            await expect(promise).rejects.toThrow();
            expect(request).toHaveBeenCalledTimes(1);
        });

        it('does not retry while offline', async () => {
            networkService.connected = false;
            vi.mocked(request).mockImplementation((async () => {
                throw new Error('offline');
            }) as any);
            const { promise } = await download();
            await expect(promise).rejects.toThrow();
            expect(request).toHaveBeenCalledTimes(1);
        });

        it('forgets the partial file and its state when the file is not the announced one', async () => {
            vi.mocked(request).mockImplementation((async () => ({
                statusCode: 200,
                contentLength: 1000,
                content: {
                    toFile: async (filePath: string) => {
                        writeFile(filePath, 400);
                        writeFile(PARTIAL_STATE, 1);
                    }
                }
            })) as any);
            const { promise } = await download();
            await expect(promise).rejects.toThrow();
            expect(File.exists(PARTIAL)).toBe(false);
            expect(File.exists(PARTIAL_STATE)).toBe(false);
        });

        it('forgets the partial file and its state when cancelled', async () => {
            vi.mocked(request).mockImplementation((async () => {
                writeFile(PARTIAL, 500);
                writeFile(PARTIAL_STATE, 1);
                ocrService.cancelDownload();
                throw new Error('request cancelled');
            }) as any);
            const { promise } = await download();
            expect(await promise).toBe(false);
            expect(File.exists(PARTIAL)).toBe(false);
            expect(File.exists(PARTIAL_STATE)).toBe(false);
        });

        it('estimates the remaining time from the bytes of this try only', async () => {
            // 8000 of the 10000 bytes were downloaded by an earlier try
            writeFile(PARTIAL, 8000);
            writeFile(PARTIAL_STATE, 1);
            vi.mocked(request).mockImplementation((async (options) => {
                options.onProgress?.(8000, 10000);
                vi.advanceTimersByTime(1000);
                options.onProgress?.(8100, 10000);
                return { statusCode: 206, contentLength: 10000, content: { toFile: async (filePath: string) => writeFile(filePath, 10000) } };
            }) as any);
            const remainings: number[] = [];
            const { promise } = await download((_progress, remainingSeconds) => {
                if (remainingSeconds !== undefined) {
                    remainings.push(remainingSeconds);
                }
            });
            await promise;
            // 100 bytes per second since the start of this try: 19 s for the last 1900 bytes
            expect(remainings).toEqual([19]);
        });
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
        ApplicationSettings.setString('tesseract_languages', '+jpn');
        await ocrService.start('eng');
        expect(ocrService.languages).toBe('jpn');
    });

    it('uses the default language when the saved value is empty', async () => {
        ApplicationSettings.setString('tesseract_languages', '');
        await ocrService.start('eng');
        expect(ocrService.languages).toBe('eng');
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
