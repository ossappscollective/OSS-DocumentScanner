import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import nodePath from 'node:path';
import { unzip } from 'plugin-zip';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { importPKPassFiles } from './pkpass-import';

const scratch = vi.hoisted(() => {
    const nodeFs = require('node:fs');
    const nodeOs = require('node:os');
    const nodePathModule = require('node:path');
    return nodeFs.mkdtempSync(nodePathModule.join(nodeOs.tmpdir(), 'pkpass-import-'));
});

vi.mock('@nativescript/core', async () => {
    const nodeFs = await import('node:fs');
    const nodePathModule = await import('node:path');
    class FakeFile {
        constructor(public path: string) {}
        get name() {
            return nodePathModule.basename(this.path);
        }
        static exists(filePath: string) {
            return nodeFs.existsSync(filePath) && nodeFs.statSync(filePath).isFile();
        }
        static fromPath(filePath: string) {
            return new FakeFile(filePath);
        }
        readText() {
            return nodeFs.promises.readFile(this.path, 'utf8');
        }
        remove() {
            nodeFs.rmSync(this.path, { force: true });
        }
    }
    class FakeFolder {
        constructor(public path: string) {}
        get name() {
            return nodePathModule.basename(this.path);
        }
        static exists(folderPath: string) {
            return nodeFs.existsSync(folderPath) && nodeFs.statSync(folderPath).isDirectory();
        }
        static fromPath(folderPath: string, create = false) {
            if (create) {
                nodeFs.mkdirSync(folderPath, { recursive: true });
            }
            return new FakeFolder(folderPath);
        }
        getFolder(name: string) {
            return FakeFolder.fromPath(nodePathModule.join(this.path, name), true);
        }
        getEntitiesSync() {
            return nodeFs.readdirSync(this.path, { withFileTypes: true }).map((entry) => {
                const entryPath = nodePathModule.join(this.path, entry.name);
                return entry.isDirectory() ? new FakeFolder(entryPath) : new FakeFile(entryPath);
            });
        }
        removeSync() {
            nodeFs.rmSync(this.path, { recursive: true, force: true });
        }
        async remove() {
            this.removeSync();
        }
    }
    return {
        ApplicationSettings: { getString: (_key: string, defaultValue?: string) => defaultValue },
        Color: (await vi.importActual<any>('@nativescript/core/color/color-common')).ColorBase,
        Screen: { mainScreen: { widthPixels: 1080, heightPixels: 1920, widthDIPs: 390, heightDIPs: 852 } },
        Observable: class Observable {},
        Utils: {},
        knownFolders: { temp: () => ({ path: nodePathModule.join(scratch, 'temp') }) },
        File: FakeFile,
        Folder: FakeFolder,
        path: { join: (...parts: string[]) => nodePathModule.join(...parts) },
        isString: (value: unknown) => typeof value === 'string',
        isObject: (value: unknown) => value !== null && typeof value === 'object'
    };
});

vi.mock('./file', async () => {
    const nodeFs = await import('node:fs');
    return { copyFolderContent: async (src: string, dst: string) => nodeFs.cpSync(src, dst, { recursive: true }) };
});

vi.mock('~/services/documents', async () => {
    const nodeFs = await import('node:fs');
    const nodePathModule = await import('node:path');
    const documentFolder = (docId: string) => {
        const folderPath = nodePathModule.join(scratch, 'docs', docId);
        return {
            path: folderPath,
            getFolder(name: string) {
                const subPath = nodePathModule.join(folderPath, name);
                nodeFs.mkdirSync(subPath, { recursive: true });
                return {
                    path: subPath,
                    getFolder(subName: string) {
                        const deepPath = nodePathModule.join(subPath, subName);
                        nodeFs.mkdirSync(deepPath, { recursive: true });
                        return { path: deepPath };
                    }
                };
            }
        };
    };
    return {
        documentsService: {
            notify: vi.fn(),
            documentRepository: {
                createDocument: async ({ id, name }) => {
                    const pages = [];
                    return {
                        id,
                        name,
                        pages,
                        folderPath: documentFolder(id),
                        async addPage(pageData, index, onCreated) {
                            const page = { ...pageData };
                            onCreated?.(page);
                            pages.splice(index, 0, page);
                            return page;
                        },
                        async save(data) {
                            if (data.pagesOrder) {
                                pages.sort((first, second) => data.pagesOrder.indexOf(first.id) - data.pagesOrder.indexOf(second.id));
                            }
                        }
                    };
                }
            },
            pkpassRepository: { createPKPass: async (pass) => pass }
        }
    };
});

const FIXTURES_DIR = nodePath.resolve(__dirname, '../../test_assets/passes');

function readPassJson(passPath: string) {
    return JSON.parse(execFileSync('unzip', ['-p', passPath, 'pass.json'], { encoding: 'utf8' }));
}

// Real files are unzipped with the system `unzip` in place of the native plugin-zip.
beforeAll(() => {
    vi.mocked(unzip).mockImplementation(async ({ archive, directory }) => {
        fs.mkdirSync(directory, { recursive: true });
        execFileSync('unzip', ['-q', '-o', archive, '-d', directory]);
    });
});

describe('importPKPassFiles', () => {
    it('orders the passes of the card by date', async () => {
        const undated = nodePath.join(FIXTURES_DIR, 'Pass-Example-Generic.pkpass');
        const flight2026 = nodePath.join(FIXTURES_DIR, '2YRvwooZ8wswnTZZhBbCeR.pkpass');
        const flight2019 = nodePath.join(FIXTURES_DIR, 'Eurowings.pkpass');

        const document = await importPKPassFiles([undated, flight2026, flight2019]);

        const expectedOrder = [flight2019, flight2026, undated].map(readPassJson);
        expect(document.pages).toHaveLength(3);
        document.pages.forEach((page, index) => {
            const savedPass = JSON.parse(fs.readFileSync(nodePath.join(document.folderPath.path, page.id, 'pkpass', 'pass.json'), 'utf8'));
            expect(savedPass).toEqual(expectedOrder[index]);
        });
    });

    it('keeps the files of each pass when they are imported together', async () => {
        const passes = ['Eurowings.pkpass', '2YRvwooZ8wswnTZZhBbCeR.pkpass', 'Pass-Example-Generic.pkpass', 'DCBLN24-QLUKT-1-passbook.pkpass'].map((fileName) => nodePath.join(FIXTURES_DIR, fileName));

        const document = await importPKPassFiles(passes);

        expect(document.pages).toHaveLength(passes.length);
        expect(new Set(document.pages.map((page) => page.id)).size).toBe(passes.length);
        for (const page of document.pages) {
            expect(fs.existsSync(nodePath.join(document.folderPath.path, page.id, 'pkpass', 'pass.json'))).toBe(true);
        }
    });

    it('keeps a file:// source in place', async () => {
        const source = nodePath.join(scratch, 'source.pkpass');
        fs.copyFileSync(nodePath.join(FIXTURES_DIR, 'Eurowings.pkpass'), source);

        await importPKPassFiles(['file://' + source]);

        expect(fs.existsSync(source)).toBe(true);
    });
});
