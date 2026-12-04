import { cancelRequest, request } from '@nativescript-community/https';
import { File, Folder, getFileAccess, knownFolders, path } from '@nativescript/core';
import type { MNNOcrOptions } from 'plugin-mnn';
import { MNNOcr } from 'plugin-mnn';
import { MnnEngine } from './engine';
import type { Quality } from './models';
import { ModelStore } from './store';
import type { Downloader, StoreFileSystem } from './store';

export const MODELS_FOLDER = 'ocr-models';

const fileSystem: StoreFileSystem = {
    size: (target) => File.fromPath(target).size,
    exists: (target) => File.exists(target) || Folder.exists(target),
    ensureDirectory(target) {
        Folder.fromPath(target);
    },
    remove(target) {
        if (File.exists(target)) {
            File.fromPath(target).removeSync();
        } else if (Folder.exists(target)) {
            Folder.fromPath(target).removeSync();
        }
    },
    move(from, to) {
        if (File.exists(to)) {
            File.fromPath(to).removeSync();
        }
        // `File.renameSync` takes a name in the same folder, this one a path
        getFileAccess().rename(from, to, (error) => {
            throw error;
        });
    },
    join: (...parts) => path.join(...parts)
};

/** the downloads of the store: https writes the file, `cancelRequest` of the tag cancels it */
export const download: Downloader = async ({ destination, onProgress, tag, url }) => {
    const response = await request({
        url,
        method: 'GET',
        tag,
        onProgress: (current, total) => {
            if (total > 0) {
                onProgress?.(current, total);
            }
        }
    });
    if (response.statusCode >= 400) {
        throw new Error(`cannot download ${url}: HTTP ${response.statusCode}`);
    }
    await response.content.toFile(destination);
};

export interface MnnCreateOptions {
    /** default: documents/ocr-models */
    modelsDirectory?: string;
    /** where the models come from, default: the one of plugin-mnn/models/manifest.json */
    baseUrl?: string;
    /** fast (default) or accurate: the biggest model that reads a language, even Latin, is used */
    quality?: () => Quality;
    /** options of MNNOcr (threads, detMaxSide...) */
    mnn?: Partial<MNNOcrOptions>;
}

export function createMnnEngine({ baseUrl, mnn, modelsDirectory = path.join(knownFolders.documents().path, MODELS_FOLDER), quality }: MnnCreateOptions) {
    const store = new ModelStore({ rootDirectory: modelsDirectory, fileSystem, download, cancel: cancelRequest, baseUrl });
    return new MnnEngine({ store, quality, create: (files) => new MNNOcr({ ...files, ...mnn }) });
}
