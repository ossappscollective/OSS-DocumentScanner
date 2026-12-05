import { beforeEach, expect, test, vi } from 'vitest';
import { PKPass } from '~/models/PKPass';
import { PKPassRepository } from './documents';

// documents.ts pulls the database layer and the models: only the repository base class matters here
vi.mock('~/db/NSQLDatabase', () => ({ default: class {} }));
vi.mock('kiss-orm/dist/Queries/SqlQuery', () => ({ default: class { static createFromTemplateString = vi.fn(); static join = vi.fn(); } }));
vi.mock('kiss-orm/dist/Queries/QueryIdentifier', () => ({ default: class {} }));
vi.mock('kiss-orm/dist/Databases/DatabaseInterface', () => ({ default: class {} }));
vi.mock('kiss-orm/dist/Repositories/CrudRepository', () => ({ default: class {} }));
vi.mock('~/models/OCRDocument', () => ({ DocFolder: class {}, OCRDocument: class {}, OCRPage: class {}, Tag: class {} }));
vi.mock('@shared/utils/batch', () => ({ doInBatch: vi.fn() }));
vi.mock('@shared/utils', () => ({ groupByArray: vi.fn() }));
vi.mock('~/services/folderUtils', () => ({ missingFolderAncestors: vi.fn() }));
vi.mock('~/utils/originals', () => ({ StorageSizes: class {} }));

// the pkpass of a page as written by the device which made the backup
const backupPass = {
    id: 'page1_pkpass',
    page_id: 'page1',
    passType: 'pkpass',
    passData: { organizationName: 'Fake Coffee' },
    images: { icon: '/storage/emulated/12/Android/data/com.akylas.cardwallet/files/data/doc1/page1/pkpass/icon.png' }
};

function createRepository() {
    const repository = new PKPassRepository(undefined);
    const createPKPass = vi.spyOn(repository, 'createPKPass').mockImplementation(async (pkpass: PKPass) => Object.assign(new PKPass(pkpass.id, pkpass.page_id), pkpass));
    const getByPageId = vi.spyOn(repository, 'getByPageId').mockResolvedValue(null);
    const deletePass = vi.fn();
    Object.assign(repository, { delete: deletePass });
    return { createPKPass, deletePass, getByPageId, repository };
}

const loadedPage = { id: 'page1', pkpass: undefined as PKPass | undefined };
const doc = { folderPath: { getFolder: (pageId: string) => ({ getFolder: (name: string) => ({ path: `/data/doc1/${pageId}/${name}` }) }) }, pages: [loadedPage] };

beforeEach(() => {
    loadedPage.pkpass = undefined;
});

test('createFromPages stores the images of the pass relative to its folder', async () => {
    const { createPKPass, repository } = createRepository();
    await repository.createFromPages(doc as never, [{ id: 'page1', pkpass: backupPass }] as never);
    expect(createPKPass).toHaveBeenCalledTimes(1);
    expect(createPKPass.mock.calls[0][0]).toMatchObject({ id: 'page1_pkpass', page_id: 'page1', images: { icon: 'icon.png' } });
});

test('createFromPages loads the pass in its page with absolute image paths', async () => {
    const { repository } = createRepository();
    await repository.createFromPages(doc as never, [{ id: 'page1', pkpass: backupPass }] as never);
    expect(loadedPage.pkpass?.images).toEqual({ icon: '/data/doc1/page1/pkpass/icon.png' });
});

test('createFromPages replaces a row left by a deleted document, the incoming pass wins', async () => {
    const { createPKPass, deletePass, getByPageId, repository } = createRepository();
    const stale = new PKPass('page1_pkpass', 'page1');
    getByPageId.mockResolvedValue(stale);
    await repository.createFromPages(doc as never, [{ id: 'page1', pkpass: backupPass }] as never);
    expect(deletePass).toHaveBeenCalledWith(stale);
    expect(createPKPass).toHaveBeenCalledTimes(1);
    expect(deletePass.mock.invocationCallOrder[0]).toBeLessThan(createPKPass.mock.invocationCallOrder[0]);
});

test('createFromPages ignores the pages without pass', async () => {
    const { createPKPass, repository } = createRepository();
    await repository.createFromPages(doc as never, [{ id: 'page2' }] as never);
    expect(createPKPass).not.toHaveBeenCalled();
});
