import { describe, expect, it } from 'vitest';
import type { ModelEntry } from './models';
import { IncompleteDownloadError, ModelStore } from './store';
import type { DownloadRequest, ModelState, StoreFileSystem } from './store';

const CATALOG: ModelEntry[] = [
    { id: 'det', kind: 'det', requires: [], bytes: 100, files: [{ name: 'det.mnn', path: 'det/det.mnn', bytes: 100 }] },
    {
        id: 'rec',
        kind: 'rec',
        requires: ['det'],
        bytes: 40,
        files: [
            { name: 'dict.txt', path: 'rec/dict.txt', bytes: 10 },
            { name: 'rec.mnn', path: 'rec/rec.mnn', bytes: 30 }
        ]
    },
    { id: 'other', kind: 'rec', requires: ['det'], bytes: 5, files: [{ name: 'other.mnn', path: 'other/other.mnn', bytes: 5 }] }
];

/** the content of a file is as long as the file */
class FakeFileSystem implements StoreFileSystem {
    files = new Map<string, string>();
    directories = new Set<string>();
    size(path: string) {
        return this.files.get(path)?.length ?? 0;
    }
    exists(path: string) {
        return this.files.has(path) || this.directories.has(path);
    }
    ensureDirectory(path: string) {
        this.directories.add(path);
    }
    remove(path: string) {
        this.files.delete(path);
        this.directories.delete(path);
        for (const key of [...this.files.keys()]) {
            if (key.startsWith(path + '/')) {
                this.files.delete(key);
            }
        }
    }
    move(from: string, to: string) {
        this.files.set(to, this.files.get(from) ?? '');
        this.files.delete(from);
    }
    join(...parts: string[]) {
        return parts.join('/');
    }
}

function createStore(options: { truncate?: string; failOn?: string; hold?: boolean } = {}) {
    const fileSystem = new FakeFileSystem();
    const requests: DownloadRequest[] = [];
    const pending: (() => void)[] = [];
    const cancelledTags: string[] = [];
    const store = new ModelStore({
        rootDirectory: 'root',
        fileSystem,
        baseUrl: 'https://models.test/',
        catalog: CATALOG,
        cancel: (tag) => cancelledTags.push(tag),
        async download(request) {
            requests.push(request);
            const bytes = CATALOG.flatMap((entry) => entry.files).find((file) => request.url === 'https://models.test/' + file.path)?.bytes ?? 0;
            request.onProgress?.(1, 2);
            if (options.hold) {
                await new Promise<void>((resolve) => pending.push(resolve));
            }
            if (cancelledTags.includes(request.tag)) {
                fileSystem.files.set(request.destination, 'partial');
                throw new Error('request cancelled');
            }
            if (request.url.endsWith(options.failOn ?? '\0')) {
                throw new Error('network');
            }
            fileSystem.files.set(request.destination, 'x'.repeat(request.url.endsWith(options.truncate ?? '\0') ? bytes - 1 : bytes));
            request.onProgress?.(2, 2);
        }
    });
    return { store, fileSystem, requests, release: () => pending.splice(0).forEach((resolve) => resolve()) };
}

const tempFiles = (fileSystem: FakeFileSystem) => [...fileSystem.files.keys()].filter((path) => path.includes('.downloads'));

describe('ModelStore', () => {
    it('installs the files of a recognizer and of its detector under the folder of the model', async () => {
        const { fileSystem, requests, store } = createStore();
        expect(store.isInstalled('rec')).toBe(false);
        expect(store.list()).toEqual([]);
        await store.download('rec');
        expect(requests.map((request) => request.url)).toEqual(['https://models.test/det/det.mnn', 'https://models.test/rec/dict.txt', 'https://models.test/rec/rec.mnn']);
        expect([...fileSystem.files.keys()].sort()).toEqual(['root/det/det.mnn', 'root/rec/dict.txt', 'root/rec/rec.mnn']);
        expect(store.directory('rec')).toBe('root/rec');
        expect(store.isInstalled('rec')).toBe(true);
        expect(store.list()).toEqual(['rec']);
        expect(store.paths('rec')).toEqual({ det: 'root/det/det.mnn', rec: 'root/rec/rec.mnn', dict: 'root/rec/dict.txt' });
        expect(store.paths('other')).toBeUndefined();
    });

    it('downloads only what is missing, and nothing when installed', async () => {
        const { requests, store } = createStore();
        await store.download('rec');
        await store.download('other');
        expect(requests.map((request) => request.url).slice(3)).toEqual(['https://models.test/other/other.mnn']);
        await store.download('other');
        expect(requests).toHaveLength(4);
    });

    it('rejects an unknown model', async () => {
        const { store } = createStore();
        await expect(store.download('nope')).rejects.toThrow('unknown model');
    });

    it('checks the size of a file before it moves it in place', async () => {
        const { fileSystem, store } = createStore({ truncate: 'rec/dict.txt' });
        await expect(store.download('rec')).rejects.toBeInstanceOf(IncompleteDownloadError);
        expect(store.isInstalled('rec')).toBe(false);
        expect(fileSystem.files.has('root/rec/dict.txt')).toBe(false);
        expect(tempFiles(fileSystem)).toEqual([]);
        // the detector that was complete stays
        expect(fileSystem.files.has('root/det/det.mnn')).toBe(true);
        expect(store.getState('rec')).toEqual({ status: 'absent' });
    });

    it('removes the partial file and goes back to absent when the download fails', async () => {
        const { fileSystem, store } = createStore({ failOn: 'rec/rec.mnn' });
        await expect(store.download('rec')).rejects.toThrow('network');
        expect(tempFiles(fileSystem)).toEqual([]);
        expect(store.isInstalled('rec')).toBe(false);
        expect(store.getState('rec')).toEqual({ status: 'absent' });
    });

    it('stops when cancelled, and does not install anything for it', async () => {
        const { fileSystem, release, requests, store } = createStore({ hold: true });
        const result = store.download('rec');
        await Promise.resolve();
        store.cancel('rec');
        release();
        await expect(result).rejects.toMatchObject({ name: 'AbortError' });
        expect(requests).toHaveLength(1);
        expect(tempFiles(fileSystem)).toEqual([]);
        expect(fileSystem.files.size).toBe(0);
        expect(store.getState('rec')).toEqual({ status: 'absent' });
    });

    it('cancels the request of the download by its tag', async () => {
        const { release, requests, store } = createStore({ hold: true });
        const result = store.download('rec');
        await Promise.resolve();
        store.cancel('rec');
        release();
        await result.catch(() => undefined);
        expect(requests[0].tag).toBe('plugin_ocr_rec');
    });

    it('ignores a cancel when nothing is downloading, the next download is not cancelled', async () => {
        const { store } = createStore();
        store.cancel('rec');
        await expect(store.download('rec')).resolves.toBeUndefined();
        expect(store.isInstalled('rec')).toBe(true);
    });

    it('reports the progress over all the files to download', async () => {
        const { store } = createStore();
        const progress: [number, number][] = [];
        await store.download('rec', { onProgress: (received, total) => progress.push([received, total]) });
        // det 100 + dict 10 + rec 30, the fake downloader reports 1/2 then 2/2 of each file
        expect(progress.every(([, total]) => total === 140)).toBe(true);
        expect(progress[progress.length - 1]).toEqual([140, 140]);
        expect(progress.map(([received]) => received)).toEqual([...progress.map(([received]) => received)].sort((first, second) => first - second));
    });

    it('runs one download for a model asked twice', async () => {
        const { release, requests, store } = createStore({ hold: true });
        const first = store.download('rec');
        const second = store.download('rec');
        await Promise.resolve();
        for (let step = 0; step < 3; step++) {
            release();
            await new Promise((resolve) => setTimeout(resolve, 0));
        }
        await Promise.all([first, second]);
        expect(requests).toHaveLength(3);
    });

    it('tells the state changes', async () => {
        const { store } = createStore();
        const changes: [string, ModelState['status']][] = [];
        const unsubscribe = store.onStateChange((id, state) => changes.push([id, state.status]));
        await store.download('rec');
        store.remove('rec');
        unsubscribe();
        store.remove('rec');
        expect(changes).toEqual([
            ['rec', 'downloading'],
            ['rec', 'installed'],
            ['rec', 'absent']
        ]);
    });

    it('removes a recognizer and its detector, unless an other recognizer needs it', async () => {
        const { fileSystem, store } = createStore();
        await store.download('rec');
        await store.download('other');
        store.remove('rec');
        expect(store.isInstalled('rec')).toBe(false);
        expect(store.isInstalled('other')).toBe(true);
        expect(fileSystem.files.has('root/det/det.mnn')).toBe(true);
        store.remove('other');
        expect([...fileSystem.files.keys()]).toEqual([]);
    });
});
