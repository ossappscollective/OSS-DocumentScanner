import { HTTPError } from '@akylas/nativescript-app-utils/error';
import { SEPARATOR } from '~/utils/constants';
import { prepareRequestOptions, request } from '../request';
import { handleResponseCode } from '../response';
import { encodePath, ensureCollectionPath, getAllDirectories, join, makePathAbsolute, normalisePath } from '../tools/path';
import { CreateDirectoryOptions, FileStat, WebDAVClientContext } from '../types';
import { getStat } from './stat';

export async function createDirectory(context: WebDAVClientContext, dirPath: string, options: CreateDirectoryOptions = {}) {
    if (!dirPath || dirPath === SEPARATOR || dirPath === '.') {
        return;
    }
    if (options.recursive === true) return createDirectoryRecursively(context, dirPath, options);
    const requestOptions = prepareRequestOptions(
        {
            url: ensureCollectionPath(join(context.remoteURL, encodePath(dirPath))),
            method: 'MKCOL' as any
        },
        context,
        options
    );
    const response = await request(requestOptions);
    try {
        await handleResponseCode(context, response, requestOptions);
    } catch (err) {
        const error = err as HTTPError;
        // RFC 4918 §9.3.1: 405 on MKCOL indicates a resource already exists; confirm it is a directory
        if (error?.statusCode === 405) {
            try {
                const stat = (await getStat(context, ensureCollectionPath(dirPath))) as FileStat;
                if (stat?.type === 'directory') {
                    return;
                }
            } catch {
                // ignore stat error and rethrow original 405 below
            }
        }
        throw err;
    }
}

async function createDirectoryRecursively(context: WebDAVClientContext, dirPath: string, options: CreateDirectoryOptions = {}): Promise<void> {
    const paths = getAllDirectories(makePathAbsolute(normalisePath(dirPath)));
    paths.sort((a, b) => {
        if (a.length > b.length) {
            return 1;
        } else if (b.length > a.length) {
            return -1;
        }
        return 0;
    });
    let creating: boolean = false;
    for (const testPath of paths) {
        if (creating) {
            await createDirectory(context, testPath, {
                ...options,
                recursive: false
            });
            continue;
        }
        try {
            const testStat = (await getStat(context, ensureCollectionPath(testPath))) as FileStat;
            if (testStat.type !== 'directory') {
                throw new Error(`Path includes a file: ${dirPath}`);
            }
        } catch (err) {
            const error = err as HTTPError;
            if (error.statusCode === 404) {
                creating = true;
                await createDirectory(context, testPath, {
                    ...options,
                    recursive: false
                });
            } else if (error.statusCode === 403 && testPath !== paths[paths.length - 1]) {
                // Some servers restrict PROPFIND on intermediate mount points; proceed to deeper segments
                continue;
            } else {
                throw err;
            }
        }
    }
}
