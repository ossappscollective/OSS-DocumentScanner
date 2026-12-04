import { MODEL_BASE_URL, MODEL_ENTRIES } from './models';
import type { ModelEntry } from './models';

/** the few file operations the store needs: the NativeScript one is in defaults.ts, the tests use a fake */
export interface StoreFileSystem {
    /** the size in bytes of a file */
    size(path: string): number;
    exists(path: string): boolean;
    ensureDirectory(path: string): void;
    /** a file or a folder with its content, nothing when it is not there */
    remove(path: string): void;
    /** replaces the destination. Both are on the same volume, so that it is atomic */
    move(from: string, to: string): void;
    join(...parts: string[]): string;
}

export interface DownloadRequest {
    url: string;
    /** the file to write */
    destination: string;
    onProgress?: (received: number, total: number) => void;
    /** identifies the request, so that it can be cancelled with ModelStoreOptions.cancel */
    tag: string;
}

export type Downloader = (request: DownloadRequest) => Promise<void>;

export interface ModelStoreOptions {
    /** the folder of the models: documents/ocr-models */
    rootDirectory: string;
    fileSystem: StoreFileSystem;
    download: Downloader;
    /** cancels the request of the tag: the downloader then rejects */
    cancel?: (tag: string) => void;
    /** the files of the catalog are relative to it. Default: the one of plugin-mnn/models/manifest.json */
    baseUrl?: string;
    catalog?: ModelEntry[];
}

export type ModelState = { status: 'absent' } | { status: 'downloading'; received: number; total: number } | { status: 'installed' };

export interface DownloadOptions {
    /** bytes of all the files this download needs, not only of the current one */
    onProgress?: (received: number, total: number) => void;
}

export interface ModelPaths {
    det: string;
    rec: string;
    dict: string;
}

/** a downloaded file is not as long as the catalog says */
export class IncompleteDownloadError extends Error {
    name = 'IncompleteDownloadError';
}

export class DownloadAbortedError extends Error {
    name = 'AbortError';
}

const TEMPORARY_DIRECTORY = '.downloads';

function downloadTag(id: string) {
    return `plugin_ocr_${id}`;
}

/**
 * The models on the disk: `<rootDirectory>/<id>/<files>`. A file is downloaded to `.downloads`, its SHA256 is checked, then it is moved in
 * place: what is in a model folder is complete and verified. A model is installed when all its files and the ones of its detector are there.
 */
export class ModelStore {
    private readonly entries: Map<string, ModelEntry>;
    private readonly baseUrl: string;
    private readonly states = new Map<string, ModelState>();
    private readonly tasks = new Map<string, Promise<void>>();
    private readonly cancelled = new Set<string>();
    private readonly listeners = new Set<(id: string, state: ModelState) => void>();

    constructor(private readonly options: ModelStoreOptions) {
        this.entries = new Map((options.catalog ?? MODEL_ENTRIES).map((entry) => [entry.id, entry]));
        this.baseUrl = options.baseUrl ?? MODEL_BASE_URL;
    }

    directory(id: string): string {
        return this.options.fileSystem.join(this.options.rootDirectory, id);
    }

    private filePath(entry: ModelEntry, file: { name: string }) {
        return this.options.fileSystem.join(this.directory(entry.id), file.name);
    }

    private isComplete(entry: ModelEntry) {
        return entry.files.every((file) => this.options.fileSystem.exists(this.filePath(entry, file)));
    }

    /** the entry and what it requires, what it requires first */
    private withDependencies(entry: ModelEntry): ModelEntry[] {
        const dependencies = entry.requires.flatMap((id) => {
            const dependency = this.entries.get(id);
            return dependency ? this.withDependencies(dependency) : [];
        });
        return [...dependencies, entry];
    }

    isInstalled(id: string): boolean {
        const entry = this.entries.get(id);
        return !!entry && this.withDependencies(entry).every((item) => this.isComplete(item));
    }

    /** where the files of an installed recognizer are, undefined when it is not (fully) installed */
    paths(id: string): ModelPaths | undefined {
        const entry = this.entries.get(id);
        const detector = this.entries.get(entry?.requires[0] ?? '');
        if (!entry || entry.kind !== 'rec' || !detector || !this.isInstalled(id)) {
            return undefined;
        }
        const [dict, model] = entry.files;
        return { det: this.filePath(detector, detector.files[0]), rec: this.filePath(entry, model), dict: this.filePath(entry, dict) };
    }

    /** the installed recognizers */
    list(): string[] {
        return [...this.entries.values()].filter((entry) => entry.kind === 'rec' && this.isInstalled(entry.id)).map((entry) => entry.id);
    }

    getState(id: string): ModelState {
        return this.states.get(id) ?? { status: this.isInstalled(id) ? 'installed' : 'absent' };
    }

    onStateChange(listener: (id: string, state: ModelState) => void): () => void {
        this.listeners.add(listener);
        return () => this.listeners.delete(listener);
    }

    private setState(id: string, state: ModelState) {
        const changed = this.getState(id).status !== state.status;
        this.states.set(id, state);
        if (changed) {
            this.listeners.forEach((listener) => listener(id, state));
        }
    }

    /** Downloads what is missing of a recognizer and its detector. A second call while it runs gets the same promise */
    download(id: string, options: DownloadOptions = {}): Promise<void> {
        const entry = this.entries.get(id);
        if (!entry) {
            return Promise.reject(new Error(`unknown model ${id}`));
        }
        const running = this.tasks.get(id);
        if (running) {
            return running;
        }
        const task = this.install(entry, options).finally(() => {
            this.tasks.delete(id);
            this.cancelled.delete(id);
        });
        this.tasks.set(id, task);
        return task;
    }

    /** stops the download of a recognizer: it rejects with DownloadAbortedError and installs nothing */
    cancel(id: string): void {
        if (this.tasks.has(id)) {
            this.cancelled.add(id);
            this.options.cancel?.(downloadTag(id));
        }
    }

    private async install(entry: ModelEntry, { onProgress }: DownloadOptions) {
        const { fileSystem } = this.options;
        const throwIfAborted = () => {
            if (this.cancelled.has(entry.id)) {
                throw new DownloadAbortedError('the download was cancelled');
            }
        };
        const pending = this.withDependencies(entry).flatMap((item) => item.files.filter((file) => !fileSystem.exists(this.filePath(item, file))).map((file) => ({ item, file })));
        if (!pending.length) {
            return;
        }
        const total = pending.reduce((sum, { file }) => sum + file.bytes, 0);
        const report = (received: number) => {
            this.setState(entry.id, { status: 'downloading', received, total });
            onProgress?.(received, total);
        };
        const temporaryDirectory = fileSystem.join(this.options.rootDirectory, TEMPORARY_DIRECTORY);
        const temporaryFiles: string[] = [];
        let completed = 0;
        report(0);
        try {
            fileSystem.ensureDirectory(temporaryDirectory);
            for (const { file, item } of pending) {
                throwIfAborted();
                const temporaryFile = fileSystem.join(temporaryDirectory, `${item.id}.${file.name}`);
                temporaryFiles.push(temporaryFile);
                try {
                    await this.options.download({
                        url: this.baseUrl + file.path,
                        destination: temporaryFile,
                        tag: downloadTag(entry.id),
                        onProgress: (received) => report(completed + Math.min(received, file.bytes))
                    });
                } catch (error) {
                    // a cancelled request rejects with whatever its client throws
                    throwIfAborted();
                    throw error;
                }
                throwIfAborted();
                const actual = fileSystem.size(temporaryFile);
                if (actual !== file.bytes) {
                    throw new IncompleteDownloadError(`${file.name}: expected ${file.bytes} bytes, got ${actual}`);
                }
                fileSystem.ensureDirectory(this.directory(item.id));
                fileSystem.move(temporaryFile, this.filePath(item, file));
                completed += file.bytes;
                report(completed);
            }
            this.setState(entry.id, { status: 'installed' });
        } catch (error) {
            temporaryFiles.forEach((file) => fileSystem.remove(file));
            this.setState(entry.id, { status: this.isInstalled(entry.id) ? 'installed' : 'absent' });
            throw error;
        }
    }

    /** removes a recognizer, and its detector when no other installed recognizer uses it */
    remove(id: string): void {
        const entry = this.entries.get(id);
        if (!entry) {
            return;
        }
        this.options.fileSystem.remove(this.directory(id));
        for (const dependency of entry.requires) {
            const used = [...this.entries.values()].some((other) => other.id !== id && other.requires.includes(dependency) && this.isComplete(other));
            if (!used) {
                this.options.fileSystem.remove(this.directory(dependency));
            }
        }
        this.setState(id, { status: 'absent' });
    }
}
