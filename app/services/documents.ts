import { isObject, isString, wrapNativeException } from '@nativescript/core/utils';
import { Optional } from '@nativescript/core/utils/typescript-utils';
import { ApplicationSettings, EventData, File, Folder, Observable, knownFolders, path } from '@nativescript/core';
import NSQLDatabase from '~/db/NSQLDatabase';
import { doInBatch } from '@shared/utils/batch';
import SqlQuery from 'kiss-orm/dist/Queries/SqlQuery';
import CrudRepository from 'kiss-orm/dist/Repositories/CrudRepository';
import { DocFolder, Document, IDocFolder, OCRDocument, OCRPage, Page, Tag } from '~/models/OCRDocument';
import { PKPass, PKPassType } from '~/models/PKPass';
import {
    EVENT_DOCUMENT_DELETED,
    EVENT_DOCUMENT_RESTORED,
    EVENT_DOCUMENT_TRASHED,
    EVENT_DOCUMENT_USE_COUNT,
    EVENT_FOLDER_ADDED,
    EVENT_FOLDER_DELETED,
    SETTINGS_ROOT_DATA_FOLDER
} from '~/utils/constants';
import { groupByArray } from '@shared/utils';
import { missingFolderAncestors } from '~/services/folderUtils';
import { StorageSizes } from '~/utils/originals';
import { basename } from '~/utils/path';
import { sortPagesByPassDate } from '~/utils/pkpass';
import DatabaseInterface from 'kiss-orm/dist/Databases/DatabaseInterface';
import QueryIdentifier from 'kiss-orm/dist/Queries/QueryIdentifier';
export const sql = SqlQuery.createFromTemplateString;

let dataFolder: Folder;

export const FOLDERS_SEPARATOR = '&&&';
export const FOLDER_COLOR_SEPARATOR = '&&';

function cleanUndefined(obj) {
    Object.keys(obj).forEach(function (key) {
        if (typeof obj[key] === 'undefined') {
            delete obj[key];
        }
    });
    return obj;
}

// helpers for accent-insensitive searches
function normalizeSearchString(value: any) {
    if (value === null || value === undefined) {
        return '';
    }
    const s = isString(value) ? value : typeof value === 'object' ? JSON.stringify(value) : String(value);
    // normalize to NFD, remove diacritics and lowercase
    const lower = s.toLowerCase();
    let normalized;
    if (__IOS__) {
        normalized = NSString.stringWithString(lower).stringByFoldingWithOptionsLocale(NSStringCompareOptions.DiacriticInsensitiveSearch, NSLocale.currentLocale);
    } else {
        normalized = java.text.Normalizer.normalize(lower, java.text.Normalizer.Form.NFD);
    }
    // some special mappings
    return normalized
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/ß/g, 'ss')
        .replace(/[łŁ]/g, 'l')
        .replace(/[øØ]/g, 'o')
        .replace(/œ/g, 'oe')
        .replace(/æ/g, 'ae');
}

function escapeLike(val: string) {
    if (!val) {
        return val;
    }
    // escape wildcard chars for LIKE patterns
    return val.replace(/[\\%_]/g, (m) => '\\' + m);
}

// createTables declares the full schema, so a redundant ADD COLUMN must be a no-op.
async function ensureColumn(sequenceDb: DatabaseInterface, query: SqlQuery) {
    try {
        await sequenceDb.query(query);
    } catch (err) {
        if (wrapNativeException(err).message.indexOf('duplicate column name') === -1) {
            throw err;
        }
    }
}

function addColumn(query: SqlQuery) {
    return (sequenceDb: DatabaseInterface) => ensureColumn(sequenceDb, query);
}

// Fresh DB shortcut: createTables already built the schema, so flag migrations done
// without replaying them. Mirrors kiss-orm's `Migrations` bookkeeping table.
async function markMigrationsApplied(database: NSQLDatabase, migrations: { [key: string]: unknown }) {
    await database.query(sql`CREATE TABLE IF NOT EXISTS Migrations( name VARCHAR(768) PRIMARY KEY NOT NULL );`);
    const names = Object.keys(migrations);
    for (let index = 0; index < names.length; index++) {
        await database.query(sql`INSERT OR IGNORE INTO Migrations VALUES (${names[index]});`);
    }
}

export class BaseRepository<T, U = T, V = any> extends CrudRepository<T, U, V> {
    constructor(data) {
        super(data);
    }
    migrations = {
        // addGroupName: sql`ALTER TABLE Groups ADD COLUMN name TEXT`,
        // addGroupOnMap: sql`ALTER TABLE Groups ADD COLUMN onMap INTEGER`
    };
    async applyMigrations() {
        const { migrations } = this;
        if (!migrations) {
            return;
        }
        try {
            await this.database.migrate(migrations);
        } catch (error) {
            console.error(error, error.stack);
        }
    }

    async backfillSearchColumns(sequenceDb: DatabaseInterface, columns: { name: string; index: string; compute: (row: any) => string | undefined }[]) {
        const table = new QueryIdentifier(this.table);
        for (let index = 0; index < columns.length; index++) {
            await ensureColumn(sequenceDb, sql`ALTER TABLE ${table} ADD COLUMN ${new QueryIdentifier(columns[index].name)} TEXT`);
        }
        const rows = await this.search();
        await doInBatch(
            rows,
            async (row) => {
                const updates: any = {};
                for (let index = 0; index < columns.length; index++) {
                    const { compute, name } = columns[index];
                    if (!row[name]) {
                        const value = compute(row);
                        if (value) {
                            updates[name] = value;
                        }
                    }
                }
                if (Object.keys(updates).length) {
                    await super.update(row, updates);
                }
            },
            10
        );
        for (let index = 0; index < columns.length; index++) {
            await sequenceDb.query(sql`CREATE INDEX IF NOT EXISTS ${new QueryIdentifier(columns[index].index)} ON ${table}(${new QueryIdentifier(columns[index].name)})`);
        }
    }
}

export class TagRepository extends BaseRepository<Tag, Tag> {
    constructor(database: NSQLDatabase) {
        super({
            database,
            table: 'Tag',
            primaryKey: 'id',
            model: Tag
        });
    }

    async createTables() {
        return this.database.query(sql`
        CREATE TABLE IF NOT EXISTS "Tag" (
            id BIGINT PRIMARY KEY NOT NULL,
            name TEXT NOT NULL
        );
        `);
    }
}
export class FolderRepository extends BaseRepository<DocFolder, IDocFolder> {
    constructor(database: NSQLDatabase) {
        super({
            database,
            table: 'Folder',
            primaryKey: 'id',
            model: DocFolder
        });
    }
    migrations = {
        addModifDate: addColumn(sql`ALTER TABLE Folder ADD COLUMN modifiedDate BIGINT`),
        fillNullModifDate: sql`UPDATE Folder SET modifiedDate = (round((julianday('now') - 2440587.5)*86400000)) WHERE modifiedDate IS NULL;`,
        createMissingFolderAncestors: async (sequenceDb: DatabaseInterface) => {
            const rows = (await sequenceDb.query(sql`SELECT id, name FROM Folder`)) as { id: number; name: string }[];
            const names = rows.map((row) => row.name);
            const missing = missingFolderAncestors(names, names);
            const usedIds = new Set(rows.map((row) => row.id));
            let id = Date.now();
            for (let index = 0; index < missing.length; index++) {
                while (usedIds.has(id)) {
                    id++;
                }
                usedIds.add(id);
                await sequenceDb.query(sql`INSERT INTO Folder ( id, name, modifiedDate ) VALUES(${id}, ${missing[index]}, ${Date.now()})`);
            }
        }
    };

    async createTables() {
        return this.database.query(sql`
        CREATE TABLE IF NOT EXISTS "Folder" (
            id BIGINT PRIMARY KEY NOT NULL,
            name TEXT NOT NULL,
            color TEXT,
            modifiedDate BIGINT
        );
        `);
    }
    async existsById(itemId: string) {
        const result = await this.exists({
            where: sql`id = ${new QueryIdentifier(itemId)}`
        });
        return result;
    }

    async findFolders(rootFolder?: DocFolder) {
        const folders = await this.search({
            select: sql`f.*, 
COUNT(d.id) AS count`,
            from: sql`Folder f`,
            postfix: new SqlQuery([
                `
                LEFT JOIN DocumentsFolders df ON f.id = df.folder_id`,
                `
                LEFT JOIN Document d ON d.id = df.document_id AND d.trashedDate IS NULL`,
                rootFolder
                    ? `
                WHERE f.name LIKE "${rootFolder.name}/%"`
                    : ``,
                `
                GROUP BY f.id;`
            ])
        });

        // there we group folders but first component like test/test
        // but the issue is that we might have mulitple folders with the same name.
        // in this case we need to return them all or some docs might appear like "lost"
        const grouped = groupByArray(folders, (folder) => [folder.name.split('/')[0]]);
        // DEV_LOG && console.log('grouped', JSON.stringify(grouped));
        return Object.keys(grouped)
            .map((k) => {
                const array = grouped[k].sort((a, b) => a.name.length - b.name.length || a.count - b.count);
                const startIndex = array.findIndex((f) => f.name.replace(new RegExp(`^${rootFolder?.name || ''}/`), '').indexOf('/') !== -1);
                const toReturn = startIndex !== -1 ? array.slice(0, startIndex) : array;

                if (startIndex !== -1 && toReturn.length) {
                    const first = toReturn[0];
                    let count = first.count;
                    let size = first.size;
                    for (let index = startIndex; index < array.length; index++) {
                        const f = array[index];
                        count += f.count;
                        size += f.size;
                    }
                    first.count = count;
                    first.size = size;
                }
                return toReturn;
            })
            .flat();
    }
    // the folder list only shows a subfolder through its parent, so every ancestor needs a real row
    async ensureAncestors(names: string[]) {
        const existing = await this.search();
        const missing = missingFolderAncestors(
            existing.map((folder) => folder.name),
            names
        );
        const usedIds = new Set(existing.map((folder) => folder.id));
        const created: DocFolder[] = [];
        let id = Date.now();
        for (let index = 0; index < missing.length; index++) {
            while (usedIds.has(id)) {
                id++;
            }
            usedIds.add(id);
            created.push(await this.create({ id, name: missing[index], modifiedDate: Date.now() }));
        }
        return created;
    }

    // unlike findFolders this keeps subfolders as their own entries: folder management works on real rows
    async findAllFolders() {
        return this.search({
            select: sql`f.*,
COUNT(d.id) AS count`,
            from: sql`Folder f`,
            postfix: sql`
LEFT JOIN DocumentsFolders df ON f.id = df.folder_id
LEFT JOIN Document d ON d.id = df.document_id AND d.trashedDate IS NULL`,
            groupBy: sql`f.id`,
            orderBy: sql`f.name COLLATE NOCASE`
        });
    }
    async findFolderById(id: number) {
        return (
            await this.search({
                select: sql`f.*, 
COUNT(pf.document_id) AS count`,
                from: sql`Folder f`,
                where: sql`f.id = ${id}`,
                postfix: sql`
LEFT JOIN DocumentsFolders pf ON f.id = pf.folder_id`
            })
        )[0];
    }

    async createModelFromAttributes(attributes: DocFolder): Promise<any> {
        const model = new DocFolder();
        Object.assign(model, attributes);
        return model;
    }
}

export class PKPassRepository extends BaseRepository<PKPass, PKPass> {
    constructor(database: NSQLDatabase) {
        super({
            database,
            table: 'PKPass',
            primaryKey: 'id',
            model: PKPass
        });
    }

    migrations = {
        addPassType: addColumn(sql`ALTER TABLE PKPass ADD COLUMN passType TEXT NOT NULL DEFAULT 'pkpass'`)
    };

    async createTables() {
        return this.database.query(sql`
        CREATE TABLE IF NOT EXISTS "PKPass" (
            id TEXT PRIMARY KEY NOT NULL,
            page_id TEXT NOT NULL,
            passType TEXT NOT NULL DEFAULT 'pkpass',
            passData TEXT NOT NULL,
            images TEXT,
            passJsonPath TEXT,
            imagesPath TEXT,
            createdDate BIGINT NOT NULL DEFAULT (round((julianday('now') - 2440587.5)*86400000)),
            modifiedDate BIGINT,
            FOREIGN KEY(page_id) REFERENCES Page(id) ON DELETE CASCADE
        );
        `);
    }

    async createPKPass(pkpass: PKPass): Promise<PKPass> {
        const createdDate = Date.now();
        return this.create(
            cleanUndefined({
                id: pkpass.id,
                page_id: pkpass.page_id,
                passType: pkpass.passType || PKPassType.PKPass,
                passData: JSON.stringify(pkpass.passData),
                images: JSON.stringify(pkpass.images),
                // passJsonPath: pkpass.passJsonPath,
                // imagesPath: pkpass.imagesPath,
                createdDate,
                modifiedDate: createdDate
            })
        );
    }

    // pages of a backup or a remote carry their pkpass nested, with the image paths of the device which wrote it
    async createFromPages(doc: OCRDocument, pages: OCRPage[]) {
        for (const { id, pkpass } of pages) {
            if (pkpass) {
                // foreign keys are off: the row of a deleted document is still there and must not win over the incoming pass
                const existing = await this.getByPageId(id);
                if (existing) {
                    await this.delete(existing);
                }
                const stored = await this.createPKPass(
                    Object.assign(new PKPass(pkpass.id, id, pkpass.passType), pkpass, {
                        page_id: id,
                        images: Object.fromEntries(Object.entries(pkpass.images ?? {}).map(([key, imagePath]) => [key, basename(imagePath)]))
                    })
                );
                // the pages of doc were created without it and a loaded page holds absolute paths
                const pkpassFolder = doc.folderPath.getFolder(id).getFolder('pkpass');
                stored.images = Object.fromEntries(Object.entries(stored.images ?? {}).map(([key, name]) => [key, path.join(pkpassFolder.path, name)]));
                const page = doc.pages.find((docPage) => docPage.id === id);
                if (page) {
                    page.pkpass = stored;
                }
            }
        }
    }

    async update(pkpass: PKPass, data?: Partial<PKPass>) {
        const toUpdate: any = {};
        if (data) {
            Object.keys(data).forEach((k) => {
                const value = data[k];
                if (k === 'passData' || k === 'images') {
                    toUpdate[k] = JSON.stringify(value);
                } else {
                    toUpdate[k] = value;
                }
            });
        }

        if (!toUpdate.modifiedDate) {
            toUpdate.modifiedDate = Date.now();
        }

        await super.update(pkpass, toUpdate);
        if (data) {
            Object.assign(pkpass, data);
        }
        return pkpass;
    }

    async createModelFromAttributes(attributes: any): Promise<PKPass> {
        const { images, passData, ...other } = attributes;
        const model = new PKPass(attributes.id, attributes.page_id || attributes.document_id, attributes.passType || PKPassType.PKPass); // Support both for migration
        Object.assign(model, {
            ...other,
            passData: typeof passData === 'string' ? JSON.parse(passData) : passData,
            images: typeof images === 'string' ? JSON.parse(images) : images
        });
        return model;
    }

    async getByPageId(pageId: string): Promise<PKPass | null> {
        const results = await this.search({
            where: sql`page_id=${pageId}`
        });
        return results.length > 0 ? results[0] : null;
    }

    // Keep for backward compatibility during migration
    async getByDocumentId(documentId: string): Promise<PKPass | null> {
        // This will be removed after migration is complete
        const results = await this.search({
            where: sql`page_id=${documentId}` // Try page_id first (might be old data)
        });
        return results.length > 0 ? results[0] : null;
    }
}

export class PageRepository extends BaseRepository<OCRPage, Page> {
    constructor(database: NSQLDatabase) {
        super({
            database,
            table: 'Page',
            primaryKey: 'id',
            model: OCRPage
        });
    }
    migrations = Object.assign(
        {
            addPageExtra: addColumn(sql`ALTER TABLE Page ADD COLUMN extra TEXT`),
            addPageName: addColumn(sql`ALTER TABLE Page ADD COLUMN name TEXT`),
            addPageBrightness: addColumn(sql`ALTER TABLE Page ADD COLUMN brightness INTEGER`),
            addPageContrasts: addColumn(sql`ALTER TABLE Page ADD COLUMN contrast INTEGER`),
            transformsSplit: sql`UPDATE Page SET transforms = replace( transforms, ',', '|' )`,
            removeDataPath: () => sql`UPDATE Page SET imagePath = replace( imagePath, ${dataFolder.path}, '' ), sourceImagePath = replace( sourceImagePath, ${dataFolder.path}, '' )`,
            addSourceImageWidth: addColumn(sql`ALTER TABLE Page ADD COLUMN sourceImageWidth INTEGER`),
            addSourceImageHeight: addColumn(sql`ALTER TABLE Page ADD COLUMN sourceImageHeight INTEGER`),
            addSourceImageRotation: addColumn(sql`ALTER TABLE Page ADD COLUMN sourceImageRotation INTEGER`),

            updatePageSearchAccentInsensitive: (sequenceDb: DatabaseInterface) =>
                this.backfillSearchColumns(sequenceDb, [
                    { name: 'nameSearch', index: 'idx_page_nameSearch', compute: (row: OCRPage) => (row.name ? normalizeSearchString(row.name) : undefined) },
                    { name: 'ocrDataSearch', index: 'idx_page_ocrDataSearch', compute: (row: OCRPage) => (row.ocrData ? normalizeSearchString(row.ocrData.text) : undefined) }
                ]),

            addPageSourceSize: (sequenceDb: DatabaseInterface) =>
                new Promise<void>(async (resolve, reject) => {
                    try {
                        await ensureColumn(sequenceDb, sql`ALTER TABLE Page ADD COLUMN sourceSize INTEGER`);
                        const pages = await this.search();
                        DEV_LOG && console.log('filling sourceSize for Pages', pages.length);
                        await doInBatch(
                            pages,
                            async (page: OCRPage) => {
                                const sourceSize = page.sourceImagePath && File.exists(page.sourceImagePath) ? File.fromPath(page.sourceImagePath).size : 0;
                                await super.update(page, { sourceSize });
                            },
                            10
                        );
                        resolve();
                    } catch (e) {
                        console.error('Error filling Page sourceSize', e);
                        reject(e);
                    }
                })
        },
        CARD_APP
            ? {
                  addQRCode: addColumn(sql`ALTER TABLE Page ADD COLUMN qrcode TEXT`),
                  addColors: addColumn(sql`ALTER TABLE Page ADD COLUMN colors TEXT`),
                  addPKPass: addColumn(sql`ALTER TABLE Page ADD COLUMN pkpass_id TEXT REFERENCES PKPass(id)`)
              }
            : {}
    );

    async createTables() {
        // pkpass_id references PKPass, only present in CardWallet
        const cardColumns = CARD_APP
            ? `,
            qrcode TEXT,
            colors TEXT,
            pkpass_id TEXT REFERENCES PKPass(id)`
            : '';
        // raw string (not sql``) so cardColumns interpolates as SQL, not a bound param
        await this.database.query(
            new SqlQuery([
                `
        CREATE TABLE IF NOT EXISTS "Page" (
            id TEXT PRIMARY KEY NOT NULL,
            createdDate BIGINT NOT NULL DEFAULT (round((julianday('now') - 2440587.5)*86400000)),
            modifiedDate NOT NULL DEFAULT (round((julianday('now') - 2440587.5)*86400000)),
            pageIndex INTEGER,
            colorType TEXT,
            colorMatrix TEXT,
            transforms TEXT,
            rotation INTEGER DEFAULT 0,
            scale INTEGER DEFAULT 1,
            crop TEXT,
            ocrData TEXT,
            width INTEGER,
            height INTEGER,
            size INTEGER,
            sourceSize INTEGER,
            sourceImagePath TEXT,
            imagePath TEXT,
            document_id TEXT,
            extra TEXT,
            name TEXT,
            brightness INTEGER,
            contrast INTEGER,
            sourceImageWidth INTEGER,
            sourceImageHeight INTEGER,
            sourceImageRotation INTEGER,
            nameSearch TEXT,
            ocrDataSearch TEXT${cardColumns},
            FOREIGN KEY(document_id) REFERENCES Document(id) ON DELETE CASCADE ON UPDATE CASCADE
        );`
            ])
        );
    }

    // after the migrations: an existing table may still miss the indexed columns before them
    async createIndexes() {
        await this.database.query(sql`CREATE INDEX IF NOT EXISTS idx_page_nameSearch ON Page(nameSearch)`);
        await this.database.query(sql`CREATE INDEX IF NOT EXISTS idx_page_ocrDataSearch ON Page(ocrDataSearch)`);
    }

    async createPage(page: OCRPage, dataFolder: string) {
        const { extra, ...others } = page;
        const createdDate = Date.now();
        return this.create(
            cleanUndefined({
                modifiedDate: createdDate,
                createdDate,
                ...others,
                imagePath: page.imagePath?.replace(dataFolder, ''),
                sourceImagePath: page.sourceImagePath?.replace(dataFolder, ''),
                extra: isObject(extra) ? JSON.stringify(extra) : extra,
                pageIndex: -1,
                rotation: page.rotation && !isNaN(page.rotation) ? page.rotation : 0,
                scale: page.scale ?? 1,
                crop: page.crop ? JSON.stringify(page.crop) : undefined,
                colorMatrix: page.colorMatrix ? JSON.stringify(page.colorMatrix) : undefined,
                ocrData: page.ocrData ? JSON.stringify(page.ocrData) : undefined,
                nameSearch: normalizeSearchString(page.name),
                ocrDataSearch: page.ocrData ? normalizeSearchString(page.ocrData.text) : undefined,
                ...(CARD_APP
                    ? {
                          qrcode: page.qrcode ? JSON.stringify(page.qrcode) : undefined,
                          colors: page.colors ? JSON.stringify(page.colors) : undefined
                      }
                    : {})
            })
        );
    }

    // gives an image to a page created without one; its code stays as is
    async fillPage(page: OCRPage, attributes: OCRPage, dataFolder: string) {
        const { document_id, id, imagePath, qrcode, sourceImagePath, ...others } = attributes;
        await this.update(
            page,
            cleanUndefined({
                ...others,
                imagePath: imagePath?.replace(dataFolder, ''),
                sourceImagePath: sourceImagePath?.replace(dataFolder, ''),
                rotation: others.rotation && !isNaN(others.rotation) ? others.rotation : 0,
                scale: others.scale ?? 1
            })
        );
        // update stores the relative paths, the model holds the absolute ones
        page.imagePath = imagePath;
        page.sourceImagePath = sourceImagePath;
        return page;
    }

    async update(page: OCRPage, data?: Partial<OCRPage>, updateModifiedDate = true) {
        if (!data) {
            const toUpdate: Partial<OCRPage> = {};
            if (updateModifiedDate) {
                toUpdate.modifiedDate = Date.now();
            }
            await this.update(page, toUpdate);
            return page;
        }
        if (updateModifiedDate && !data.modifiedDate) {
            data.modifiedDate = Date.now();
        }
        const toSave: Partial<Document> = {};
        const toUpdate: any = {};
        Object.keys(data).forEach((k) => {
            const value = data[k];
            toSave[k] = value;
            if (k === 'extra') {
                toUpdate[k] = JSON.stringify(Object.assign(page.extra || {}, value));
            } else if (k === 'ocrData') {
                toUpdate[k] = value == null ? null : JSON.stringify(value);
                toUpdate.ocrDataSearch = value == null ? null : normalizeSearchString(value.text);
                if (value == null) Object.assign(toSave, { ocrDataSearch: null });
            } else if (k === 'name') {
                toUpdate[k] = value;
                toUpdate.nameSearch = normalizeSearchString(value);
                // `typeof null` is 'object': null must be stored as SQL NULL, not as the "null" string
            } else if (value !== null && (typeof value === 'object' || Array.isArray(value))) {
                toUpdate[k] = JSON.stringify(value);
            } else {
                toUpdate[k] = value;
            }
        });

        await super.update(page, toUpdate);
        Object.assign(page, toSave);
        return page;
    }
    async createModelFromAttributes(attributes: OCRPage): Promise<any> {
        const { colorMatrix, colors, crop, document_id, extra, id, imagePath, ocrData, qrcode, sourceImagePath, ...other } = attributes as any;
        const model = new OCRPage(id, document_id);
        Object.assign(model, {
            ...other,
            // imagePath,
            // sourceImagePath,
            imagePath: imagePath ? dataFolder.path + imagePath : null,
            sourceImagePath: sourceImagePath ? dataFolder.path + sourceImagePath : null,
            extra: isString(extra) ? JSON.parse(extra) : extra,
            crop: typeof crop === 'string' ? JSON.parse(crop) : crop,
            colorMatrix: typeof colorMatrix === 'string' ? JSON.parse(colorMatrix) : colorMatrix,
            ocrData: typeof ocrData === 'string' ? JSON.parse(ocrData) : ocrData,
            ...(CARD_APP
                ? {
                      qrcode: typeof qrcode === 'string' ? JSON.parse(qrcode) : qrcode,
                      colors: typeof colors === 'string' ? JSON.parse(colors) : colors
                  }
                : {})
        });
        return model;
    }
}

export class DocumentRepository extends BaseRepository<OCRDocument, Document> {
    constructor(
        database: NSQLDatabase,
        public pagesRepository: PageRepository,
        public tagsRepository: TagRepository,
        public foldersRepository: FolderRepository,
        public pkpassRepository?: PKPassRepository
    ) {
        super({
            database,
            table: 'Document',
            primaryKey: 'id',
            model: OCRDocument
        });
    }

    async createTables() {
        return Promise.all([
            this.database.query(sql`
            CREATE TABLE IF NOT EXISTS "Document" (
                id TEXT PRIMARY KEY NOT NULL,
                createdDate BIGINT NOT NULL DEFAULT (strftime('%Y-%m-%d %H:%M:%f', 'now')),
                modifiedDate BIGINT NOT NULL DEFAULT (strftime('%Y-%m-%d %H:%M:%f', 'now')),
                name TEXT,
                _synced INTEGER DEFAULT 0,
                favorite INTEGER NOT NULL DEFAULT 0,
                usedDate BIGINT,
                useCount INTEGER NOT NULL DEFAULT 0,
                extra TEXT,
                pagesOrder TEXT,
                trashedDate BIGINT,
                nameSearch TEXT
                );
        `),
            this.database.query(sql`
        CREATE TABLE IF NOT EXISTS "DocumentsTags" (
            document_id TEXT,
            tag_id TEXT,
            PRIMARY KEY(document_id, tag_id),
            FOREIGN KEY(document_id) REFERENCES Document(id) ON DELETE CASCADE,
            FOREIGN KEY(tag_id) REFERENCES Tag(id) ON DELETE CASCADE
        );
    `),
            this.database.query(sql`
        CREATE TABLE IF NOT EXISTS "DocumentsFolders" (
            document_id TEXT,
            folder_id TEXT,
            PRIMARY KEY(document_id, folder_id),
            FOREIGN KEY(document_id) REFERENCES Document(id) ON DELETE CASCADE,
            FOREIGN KEY(folder_id) REFERENCES Folder(id) ON DELETE CASCADE
        );
    `)
        ]);
    }

    async createIndexes() {
        await this.database.query(sql`CREATE INDEX IF NOT EXISTS idx_doc_nameSearch ON Document(nameSearch)`);
    }

    migrations = {
        addExtra: addColumn(sql`ALTER TABLE Document ADD COLUMN extra TEXT`),
        addPagesOrder: addColumn(sql`ALTER TABLE Document ADD COLUMN pagesOrder TEXT`),
        addFavorite: addColumn(sql`ALTER TABLE Document ADD COLUMN favorite INTEGER NOT NULL DEFAULT 0`),
        addUsedDate: addColumn(sql`ALTER TABLE Document ADD COLUMN usedDate BIGINT`),
        addUseCount: addColumn(sql`ALTER TABLE Document ADD COLUMN useCount INTEGER NOT NULL DEFAULT 0`),
        addTrashedDate: addColumn(sql`ALTER TABLE Document ADD COLUMN trashedDate BIGINT`),

        updateDocSearchAccentInsensitive: (sequenceDb: DatabaseInterface) =>
            this.backfillSearchColumns(sequenceDb, [{ name: 'nameSearch', index: 'idx_doc_nameSearch', compute: (row: OCRDocument) => (row.name ? normalizeSearchString(row.name) : undefined) }])
    };

    async createDocument(document: Document) {
        const { extra, folders, ...others } = document;
        const createdDate = Date.now();
        const doc = await this.create(
            cleanUndefined({
                createdDate,
                modifiedDate: createdDate,
                ...others,
                extra: isObject(extra) ? JSON.stringify(extra) : extra,
                _synced: 0,
                pagesOrder: others.pagesOrder ? JSON.stringify(others.pagesOrder) : undefined,
                nameSearch: normalizeSearchString(others.name)
            })
        );
        if (folders) {
            for (let index = 0; index < folders.length; index++) {
                await doc.setFolder({ folderId: folders[index], notify: false });
            }
            doc.folders = folders;
        }
        doc.pages = [];
        return doc;
    }

    async update(document: OCRDocument, data?: Partial<OCRDocument>, updateModifiedDate = true) {
        // DEV_LOG && console.log('doc update', data);
        if (!data) {
            const toUpdate: Partial<OCRDocument> = {
                _synced: 0
            };
            if (updateModifiedDate) {
                toUpdate.modifiedDate = Date.now();
            }
            await this.update(document, toUpdate);
            return document;
        }
        if (updateModifiedDate && !data.modifiedDate) {
            data.modifiedDate = Date.now();
        }
        if (data._synced === undefined) {
            data._synced = 0;
        }
        const toSave: Partial<Document> = {};
        const toUpdate: any = {};
        Object.keys(data).forEach((k) => {
            const value = data[k];
            toSave[k] = value;
            if (k === 'extra') {
                toUpdate[k] = JSON.stringify(Object.assign(document.extra || {}, value));
            } else if (k === 'name') {
                toUpdate[k] = value;
                toUpdate.nameSearch = normalizeSearchString(value);
            } else if (k === 'favorite' || k === 'usedDate' || k === 'useCount' || k === 'trashedDate') {
                toUpdate[k] = value;
            } else if (typeof value === 'object' || Array.isArray(value)) {
                toUpdate[k] = JSON.stringify(value);
            } else {
                toUpdate[k] = value;
            }
        });

        await super.update(document, toUpdate);
        Object.assign(document, toSave);
        // DEV_LOG && console.log('update doc', toSave, document._synced);
        return document;
    }

    async incrementUsage(document: OCRDocument) {
        const usedDate = Date.now();
        const useCount = (document.useCount || 0) + 1;
        await super.update(document, { usedDate, useCount });
        document.usedDate = usedDate;
        document.useCount = useCount;
        documentsService.notify({ eventName: EVENT_DOCUMENT_USE_COUNT, documents: [document] } as SingleDocumentEventData);
    }
    async addTag(document: OCRDocument, tagId: string) {
        try {
            let tag: Tag;
            try {
                tag = await this.tagsRepository.get(tagId);
            } catch (error) {}
            // console.log('addGroupToItem', group);
            if (!tag) {
                tag = await this.tagsRepository.create({ id: tagId, name: tagId });
            }
            const relation = await this.database.query(sql` SELECT * FROM DocumentsTags WHERE "document_id" = ${document.id} AND "tag_id" = ${tagId}`);
            if (relation.length === 0) {
                await this.database.query(sql` INSERT INTO DocumentsTags ( document_id, tag_id ) VALUES(${document.id}, ${tagId})`);
            }
            document.tags = document.tags || [];
            document.tags.push(tagId);
        } catch (error) {
            console.error(error, error.stack);
        }
    }

    async getItem(itemId: string) {
        const element = await this.get(itemId);
        return element;
    }
    async search(args: { end?: SqlQuery; from?: SqlQuery; postfix?: SqlQuery; select?: SqlQuery; where?: SqlQuery; orderBy?: SqlQuery } = {}) {
        const result = await super.search({ ...args });
        // remove all documents with no Page, it is a bug and should never happen

        return result.filter((d) => d.pages?.length > 0);
    }
    async existsById(itemId: string) {
        const result = await this.exists({
            where: sql`id = ${new QueryIdentifier(itemId)}`
        });
        return result;
    }
    async findDocuments({
        fields = ['*'],
        filter,
        folder,
        omitThoseWithFolders = false,
        order = 'id DESC'
    }: { filter?: string; folder?: DocFolder; omitThoseWithFolders?: boolean; order?: string; fields?: string[] } = {}) {
        // Build the secondary sort expression. All columns are on the Document alias "d".
        const secondaryOrder = `d.${order}`;
        // Always sort favorites first, then by the user-selected key
        const orderBy = new SqlQuery([`d.favorite DESC, ${secondaryOrder}`]);

        const args = {
            select: new SqlQuery([
                `${fields.map((f) => `d.${f}`).join(',')},
            group_concat(f.id, '${FOLDERS_SEPARATOR}') AS folders`
            ]),
            from: sql`Document d`,
            orderBy,
            groupBy: sql`d.id`
        } as any;

        const foldersPostfix = `LEFT JOIN 
    DocumentsFolders df ON d.id = df.document_id
LEFT JOIN 
    Folder f ON df.folder_id = f.id`;

        if (filter?.length || folder) {
            if (filter?.length) {
                const normalizedFilter = normalizeSearchString(filter);
                const escaped = escapeLike(normalizedFilter);
                const where = `(p.nameSearch LIKE '%${escaped}%' OR d.nameSearch LIKE '%${escaped}%' OR p.ocrDataSearch LIKE '%${escaped}%' OR d.extra LIKE '%${escaped}%') AND d.trashedDate IS NULL`;
                if (folder) {
                    args.postfix = sql` LEFT JOIN Page p ON p.document_id = d.id `;
                    args.where = new SqlQuery([`df.folder_id = ${folder.id} AND (${where})`]);
                } else {
                    args.postfix = sql` LEFT JOIN Page p ON p.document_id = d.id `;
                    args.where = new SqlQuery([where]);
                }
            } else {
                args.where = new SqlQuery([`df.folder_id = ${folder.id} AND d.trashedDate IS NULL`]);
            }
            args.postfix = new SqlQuery((args.postfix ? [args.postfix] : []).concat([foldersPostfix]));
        } else {
            if (omitThoseWithFolders) {
                args.select = sql`d.*`;
                args.from = sql`Document d`;
                args.where = sql`d.id NOT IN(SELECT document_id FROM DocumentsFolders) AND d.trashedDate IS NULL`;
            } else {
                args.where = sql`d.trashedDate IS NULL`;
                args.postfix = new SqlQuery((args.postfix ? [args.postfix] : []).concat([foldersPostfix]));
            }
        }
        return this.search(args);
    }
    async findTrashedDocuments({ order = 'trashedDate DESC' }: { order?: string } = {}) {
        const orderBy = new SqlQuery([`${order}`]);
        return this.search({
            from: sql`Document`,
            where: sql`trashedDate IS NOT NULL`,
            orderBy
        } as any);
    }
    async createModelFromAttributes(attributes: Required<any> | OCRDocument): Promise<any> {
        const { extra, folders, id, pagesOrder, ...others } = attributes;
        // DEV_LOG && console.log('createModelFromAttributes', id, folders, typeof folders);
        const document = new OCRDocument(id);
        Object.assign(document, {
            id,
            ...others,
            folders: (typeof folders === 'string' ? folders.split(FOLDERS_SEPARATOR) : folders)?.map((f) => parseInt(f, 10)),
            extra: isString(extra) ? JSON.parse(extra) : extra,
            pagesOrder: typeof pagesOrder === 'string' && pagesOrder.length ? JSON.parse(pagesOrder) : pagesOrder
        });

        let pages = await this.pagesRepository.search({ where: sql`document_id = ${document.id}` });
        if (pages.length) {
            const { pagesOrder } = document;
            if (pagesOrder) {
                pages = pages.sort(function (a, b) {
                    return pagesOrder.indexOf(a.id) - pagesOrder.indexOf(b.id);
                });
                document.pages = pages;
            } else {
                // pagesOrder was not existing before let s create it.
                pages = pages.sort(function (a, b) {
                    return a['pageIndex'] - b['pageIndex'];
                });
                document.pages = pages;
                await document.save({}, true);
            }
            if (CARD_APP) {
                // Load PKPass data for each page
                for (const page of pages) {
                    if (page.pkpass_id) {
                        page.pkpass = await this.pkpassRepository.getByPageId(page.id);
                        const images = page.pkpass.images;
                        const docFolder = document.folderPath;
                        const pageFolder = docFolder.getFolder(page.id);
                        const pkpassFolder = pageFolder.getFolder('pkpass');
                        // DEV_LOG && console.log('loading pkpass', images, pkpassFolder.path);
                        Object.keys(images).map((key) => (images[key] = path.join(pkpassFolder.path, images[key])));
                        // DEV_LOG && console.log('loading pkpass1', images, pkpassFolder.path);
                    }
                }
                // cards imported before the passes were sorted by date keep their import order
                const sortedPages = sortPagesByPassDate(pages);
                if (pages.every((page) => page.pkpass) && sortedPages.some((page, index) => page !== pages[index])) {
                    document.pages = sortedPages;
                    await document.save({ pagesOrder: sortedPages.map((page) => page.id) }, false, false);
                }
            }
        }

        return document;
    }
}

export type DocumentEventData = Optional<EventData<Observable>, 'object'> & { fromWorker?: true };

export interface SingleDocumentEventData extends DocumentEventData {
    doc?: OCRDocument;
    folder?: DocFolder;
}
export interface DocumentAddedEventData extends SingleDocumentEventData {
    shouldFocus?: boolean;
}
export interface DocumentMovedFolderEventData extends SingleDocumentEventData {
    oldFolderId?: number;
}
export interface DocumentFolderAddedEventData extends DocumentEventData {
    folder?: DocFolder;
}
export interface FolderUpdatedEventData extends DocumentEventData {
    folder?: DocFolder;
    changedProps: Set<string>;
}
export interface DocumentPagesAddedEventData extends SingleDocumentEventData {
    pages?: OCRPage[];
}
export interface DocumentPageDeletedEventData extends SingleDocumentEventData {
    pageIndex?: number;
}
export interface DocumentPageUpdatedEventData extends SingleDocumentEventData {
    pageIndex?: number;
    imageUpdated?: boolean;
}
export interface DocumentUpdatedEventData extends SingleDocumentEventData {
    updateModifiedDate?: boolean;
    changedProps: Set<string>;
}
export interface DocumentDeletedEventData extends DocumentEventData {
    documents?: OCRDocument[];
    folders?: number[];
}
export interface FolderDeletedEventData extends DocumentEventData {
    folders: DocFolder[];
}
export interface DocumentTrashedEventData extends DocumentEventData {
    documents?: OCRDocument[];
}
export interface DocumentRestoredEventData extends DocumentEventData {
    documents?: OCRDocument[];
}

export type DocumentEvents =
    | DocumentAddedEventData
    | DocumentDeletedEventData
    | DocumentUpdatedEventData
    | DocumentPagesAddedEventData
    | DocumentPageDeletedEventData
    | DocumentPageUpdatedEventData
    | DocumentMovedFolderEventData;

let ID = 0;
export class DocumentsService extends Observable {
    static DB_NAME = 'db.sqlite';
    rootDataFolder: string;
    dataFolder: Folder;
    id: number;
    // connection: Connection;
    started = false;
    db: NSQLDatabase;
    pageRepository: PageRepository;
    tagRepository: TagRepository;
    folderRepository: FolderRepository;
    documentRepository: DocumentRepository;
    pkpassRepository?: PKPassRepository;

    constructor() {
        super();
        this.id = ID++;
    }
    // inWorker: the main thread already created the tables and ran the migrations
    async start(inWorker = false) {
        if (this.started) {
            return;
        }
        let rootDataFolder;
        if (__ANDROID__) {
            rootDataFolder = ApplicationSettings.getString(SETTINGS_ROOT_DATA_FOLDER);
            if (rootDataFolder && !Folder.exists(rootDataFolder)) {
                rootDataFolder = null;
                ApplicationSettings.remove(SETTINGS_ROOT_DATA_FOLDER);
            }
            if (!rootDataFolder) {
                rootDataFolder = knownFolders.externalDocuments().path;
                if (__ANDROID__) {
                    //we need to check if the sdcard is actually readable. it could be an ext3/ext4 where we can't write
                    // in this case we wan't to use internal storage
                    try {
                        Folder.fromPath(rootDataFolder).getFolder('data');
                    } catch (error) {
                        rootDataFolder = knownFolders.documents().path;
                    }
                }
                ApplicationSettings.setString(SETTINGS_ROOT_DATA_FOLDER, rootDataFolder);
            }
        } else {
            // on iOS we cant store any knownFolders cause their path can change upon app upgrade
            rootDataFolder = knownFolders.externalDocuments().path;
        }
        this.rootDataFolder = rootDataFolder;
        dataFolder = this.dataFolder = Folder.fromPath(rootDataFolder).getFolder('data');
        DEV_LOG && console.info('DocumentsService', 'start', this.id, rootDataFolder, inWorker, dataFolder.path);

        const filePath = path.join(rootDataFolder, DocumentsService.DB_NAME);
        const databaseFileExisted = File.exists(filePath);
        DEV_LOG && console.log('DocumentsService', 'dbFileName', filePath, databaseFileExisted);

        this.db = new NSQLDatabase(filePath, { transformBlobs: false });

        this.pageRepository = new PageRepository(this.db);
        this.tagRepository = new TagRepository(this.db);
        this.folderRepository = new FolderRepository(this.db);
        if (CARD_APP) {
            this.pkpassRepository = new PKPassRepository(this.db);
        }
        this.documentRepository = new DocumentRepository(this.db, this.pageRepository, this.tagRepository, this.folderRepository, this.pkpassRepository);
        if (!inWorker) {
            await this.documentRepository.createTables();
            await this.pageRepository.createTables();
            await this.tagRepository.createTables();
            await this.folderRepository.createTables();
            if (CARD_APP) {
                await this.pkpassRepository.createTables();
            }
            const migrations = Object.assign(
                {},
                this.documentRepository.migrations,
                this.pageRepository.migrations,
                this.tagRepository.migrations,
                this.folderRepository.migrations,
                CARD_APP ? this.pkpassRepository.migrations : {}
            );
            try {
                if (databaseFileExisted) {
                    await this.db.migrate(migrations);
                } else {
                    await markMigrationsApplied(this.db, migrations);
                }
                await this.documentRepository.createIndexes();
                await this.pageRepository.createIndexes();
            } catch (error) {
                console.error('error applying migrations', error, error.stack);
            }
        }

        this.started = true;
        this.notify({ eventName: 'started' });
    }
    /** What every page of every document uses on disk, split between processed and original images. */
    async getStorageSizes(): Promise<StorageSizes & { documentsCount: number }> {
        const result = await this.db.query(sql`SELECT SUM(p.size) AS size, SUM(p.sourceSize) AS sourceSize, COUNT(DISTINCT p.document_id) AS documentsCount
FROM Page p
LEFT JOIN Document d ON d.id = p.document_id
WHERE d.trashedDate IS NULL`);
        const { documentsCount, size, sourceSize } = result[0] ?? {};
        return { size: size || 0, sourceSize: sourceSize || 0, total: (size || 0) + (sourceSize || 0), documentsCount: documentsCount || 0 };
    }
    async deleteDocuments(documents: OCRDocument[]) {
        DEV_LOG &&
            console.log(
                'deleteDocuments',
                documents.map((d) => d.id)
            );

        await doInBatch<OCRDocument, void>(
            documents,
            async (d: OCRDocument) => {
                const id = d.id;
                DEV_LOG && console.log('deleteDocument', id);
                await Promise.all(d.pages.map((p) => this.pageRepository.delete(p)));
                await this.documentRepository.delete(d);
                await d.removeFromFolder();
                await d.removeFromDisk();
                // we notify on each delete so that UI updates fast
                this.notify({ eventName: EVENT_DOCUMENT_DELETED, documents: [d], folders: d.folders } as DocumentDeletedEventData);
            },
            1
        );
        // await this.documentRepository.delete(model);
        // await Promise.all(documents.map((d) => Promise.all(d.pages.map((p) => this.pageRepository.delete(p)).concat(this.documentRepository.delete(d), d.removeFromFolder()))));
        // await OCRDocument.delete(docs.map((d) => d.id));
        // documents.forEach((doc) => doc.removeFromDisk());
        // this.notify({ eventName: EVENT_DOCUMENT_DELETED, documents } as DocumentDeletedEventData);
    }
    async deleteFolders(folders: DocFolder[]) {
        if (!folders.length) {
            return;
        }
        const ids = SqlQuery.join(
            folders.map((folder) => sql`${folder.id}`),
            sql`,`
        );
        // foreign keys are off on this database: the ON DELETE CASCADE on DocumentsFolders never fires
        await this.db.query(sql`DELETE FROM DocumentsFolders WHERE folder_id IN (${ids})`);
        await this.db.query(sql`DELETE FROM Folder WHERE id IN (${ids})`);
        this.notify({ eventName: EVENT_FOLDER_DELETED, folders } as FolderDeletedEventData);
    }
    async createFolder(name: string) {
        const existing = (await this.folderRepository.search({ where: sql`name=${name}` }))[0];
        if (existing) {
            return existing;
        }
        const folder = await this.folderRepository.create({ id: Date.now(), name, modifiedDate: Date.now() });
        const ancestors = await this.folderRepository.ensureAncestors([name]);
        ancestors.concat(folder).forEach((added) => this.notify({ eventName: EVENT_FOLDER_ADDED, folder: added } as DocumentFolderAddedEventData));
        return folder;
    }
    async trashDocuments(documents: OCRDocument[]) {
        DEV_LOG &&
            console.log(
                'trashDocuments',
                documents.map((d) => d.id)
            );
        const trashedDate = Date.now();
        await doInBatch<OCRDocument, void>(
            documents,
            async (d: OCRDocument) => {
                await this.documentRepository.update(d, { trashedDate }, false);
                // fire EVENT_DOCUMENT_DELETED for sync compatibility: trashed docs are treated as deleted by sync
                this.notify({ eventName: EVENT_DOCUMENT_DELETED, documents: [d], folders: d.folders } as DocumentDeletedEventData);
            },
            1
        );
        this.notify({ eventName: EVENT_DOCUMENT_TRASHED, documents } as DocumentTrashedEventData);
    }
    async restoreDocuments(documents: OCRDocument[]) {
        DEV_LOG &&
            console.log(
                'restoreDocuments',
                documents.map((d) => d.id)
            );
        await doInBatch<OCRDocument, void>(
            documents,
            async (d: OCRDocument) => {
                await this.documentRepository.update(d, { trashedDate: null }, false);
            },
            1
        );
        this.notify({ eventName: EVENT_DOCUMENT_RESTORED, documents } as DocumentRestoredEventData);
    }
    stop() {
        DEV_LOG && console.log('DocumentsService stop');
        if (!this.started) {
            return;
        }
        this.started = false;
        this.db?.disconnect();
        this.db = null;
    }

    async saveDocument(doc: OCRDocument) {
        this.documentRepository.update(doc);
        // doc.save();
    }
}
export const documentsService = new DocumentsService();
