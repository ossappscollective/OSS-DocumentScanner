import { beforeEach, expect, test, vi } from 'vitest';
import { BackupService } from './backup';
import type { DocumentsService } from './documents';

// in-memory file system: file path -> text, folder path -> names of its sub folders
const fakeFs = vi.hoisted(() => {
    const texts = new Map<string, string>();
    const subFolders = new Map<string, string[]>();
    class File {
        static exists = (filePath: string) => texts.has(filePath);
        constructor(public path: string) {}
        readTextSync() {
            return texts.get(this.path);
        }
    }
    class Folder {
        static exists = (folderPath: string) => subFolders.has(folderPath);
        constructor(public path: string) {}
        getFile(name: string) {
            return new File(`${this.path}/${name}`);
        }
        getFolder(name: string) {
            return new Folder(`${this.path}/${name}`);
        }
        async getEntities() {
            return (subFolders.get(this.path) ?? []).map((name) => new Folder(`${this.path}/${name}`));
        }
        async remove() {}
    }
    return { File, Folder, subFolders, texts };
});

vi.mock('@nativescript/core', () => ({
    File: fakeFs.File,
    Folder: fakeFs.Folder,
    knownFolders: { temp: () => ({ getFolder: () => new fakeFs.Folder('/restore') }) },
    path: { join: (...parts: string[]) => parts.join('/') }
}));
vi.mock('plugin-zip', () => ({ unzip: vi.fn(), zip: vi.fn() }));
vi.mock('~/utils/file', () => ({ copyFolderContent: vi.fn() }));
vi.mock('~/utils/constants', () => ({
    DOCUMENT_DATA_FILENAME: 'data.json',
    EVENT_DOCUMENT_ADDED: 'documentAdded',
    FOLDERS_DATA_FILENAME: 'folders.json'
}));

// a CardWallet page as written by createBackup: the loaded pkpass is nested in it
const pkpass = {
    id: 'page1_pkpass',
    page_id: 'page1',
    passType: 'pkpass',
    passData: { organizationName: 'Fake Coffee' },
    images: { icon: '/storage/emulated/12/Android/data/com.akylas.cardwallet/files/data/doc1/page1/pkpass/icon.png' }
};
const backupPage = { id: 'page1', document_id: 'doc1', imagePath: null, pkpass_id: 'page1_pkpass', pkpass };

function createDocumentsService() {
    const addPages = vi.fn();
    const createFromPages = vi.fn();
    const documentsService = {
        dataFolder: { getFolder: (name: string) => ({ path: `/data/${name}`, getFolder: (child: string) => ({ path: `/data/${name}/${child}` }) }) },
        documentRepository: { existsById: async () => false, createDocument: async () => ({ id: 'doc1', addPages }) },
        folderRepository: { existsById: async () => false, create: vi.fn() },
        pkpassRepository: { createFromPages },
        notify: vi.fn()
    };
    return { addPages, createFromPages, documentsService };
}

// the fake only holds what restoreBackup reads
function restore(documentsService: unknown) {
    return BackupService.restoreBackup(documentsService as DocumentsService, '/backup.zip');
}

beforeEach(() => {
    fakeFs.texts.clear();
    fakeFs.subFolders.clear();
    fakeFs.subFolders.set('/restore/data', ['doc1']);
    fakeFs.subFolders.set('/restore/data/doc1', []);
    fakeFs.texts.set('/restore/data/doc1/data.json', JSON.stringify({ db_version: 2, id: 'doc1', pages: [backupPage] }));
});

test('restoreBackup does not hand the nested pkpass to addPages, it is not a Page column', async () => {
    const { addPages, documentsService } = createDocumentsService();
    await restore(documentsService);
    const [restoredPages] = addPages.mock.calls[0];
    expect(restoredPages).toHaveLength(1);
    expect(restoredPages[0]).not.toHaveProperty('pkpass');
    expect(restoredPages[0]).toHaveProperty('pkpass_id', 'page1_pkpass');
});

test('restoreBackup creates the PKPass rows once the pages exist', async () => {
    const { addPages, createFromPages, documentsService } = createDocumentsService();
    await restore(documentsService);
    expect(createFromPages).toHaveBeenCalledTimes(1);
    const [doc, pages] = createFromPages.mock.calls[0];
    expect(doc).toHaveProperty('id', 'doc1');
    expect(pages).toEqual([expect.objectContaining({ id: 'page1', pkpass })]);
    expect(createFromPages.mock.invocationCallOrder[0]).toBeGreaterThan(addPages.mock.invocationCallOrder[0]);
});

test('restoreBackup keeps a page without image without image, a pass has none', async () => {
    const { addPages, documentsService } = createDocumentsService();
    await restore(documentsService);
    const [restoredPages] = addPages.mock.calls[0];
    expect(restoredPages[0].imagePath).toBeFalsy();
});
