/**
 * Pure export-related utilities, kept free of UI/device dependencies so they
 * can be covered by unit tests.
 */
import { ApplicationSettings } from '@nativescript/core';
import { FILENAME_USE_DOCUMENT_NAME, SETTINGS_FILE_NAME_USE_DOCUMENT_NAME } from './constants';
import { cleanExportFilename, getFormatedDateForFilename } from './utils.common';

/**
 * Given an ordered list of filenames that may contain runs of identical
 * entries (e.g. because multiple pages share the same timestamp), append a
 * zero-padded numeric suffix (`_001`, `_002`, …) to every duplicate so that
 * every entry in the returned array is unique within its run.
 *
 * The comparison is sequential: only consecutive equal names are detected as
 * duplicates, which matches the original export behaviour where pages are
 * sorted by creation date before naming.
 *
 * @example
 * deduplicateFilenames(['a', 'a', 'b', 'b', 'b', 'c'])
 * // => ['a', 'a_001', 'b', 'b_001', 'b_002', 'c']
 */
export function deduplicateFilenames(names: string[]): string[] {
    const result = [...names];
    let lastName: string | undefined;
    let renameDelta = 1;

    for (let index = 0; index < result.length; index++) {
        const name = result[index];
        if (name === lastName) {
            result[index] = name + '_' + (renameDelta++ + '').padStart(3, '0');
            // lastName is intentionally kept as the original `name` so that
            // subsequent duplicates are compared against the first occurrence.
        } else {
            lastName = name;
            renameDelta = 1;
        }
    }

    return result;
}

export interface ExportImagePage {
    createdDate: number;
    documentName?: string;
    /** position of the page in its document */
    pageIndex?: number;
}

/**
 * Builds the final, collision-free list of image filenames used when exporting
 * several pages at once.
 *
 * With `useDocumentName` (the "use document name" setting) a page of a named
 * document is called `<document name>_<page number>`. Otherwise its creation date
 * goes through the user's configured filename format (`getFormatedDateForFilename`).
 * Both are cleaned of characters forbidden in filenames, then consecutive
 * duplicates get a numeric suffix so no export overwrites another.
 *
 * `pages` must already be in export order (sorted by creation date) because
 * deduplication only looks at adjacent entries.
 */
export function buildExportImageNames(
    pages: ExportImagePage[],
    dateFormat?: string,
    useDocumentName = ApplicationSettings.getBoolean(SETTINGS_FILE_NAME_USE_DOCUMENT_NAME, FILENAME_USE_DOCUMENT_NAME)
): string[] {
    return deduplicateFilenames(
        pages.map(({ createdDate, documentName, pageIndex = 0 }) =>
            useDocumentName && documentName ? cleanExportFilename(documentName) + '_' + (pageIndex + 1) : getFormatedDateForFilename(createdDate, dateFormat)
        )
    );
}
