import { AuthType, FileStat, createClient } from '~/webdav';
import type { WebdavSyncOptions } from '~/services/sync/webdav/Webdav';
import { join, normalisePath } from '~/webdav/tools/path';

export interface WebdavDirectoryEntry {
    name: string;
    path: string;
}

/**
 * Normalizes a WebDAV URL by ensuring an http(s) scheme and stripping trailing slashes.
 */
export function normalizeWebdavBrowserUrl(rawUrl: string): string {
    if (!rawUrl || !rawUrl.trim()) {
        return '';
    }
    let url = rawUrl.trim();
    if (!/^https?:\/\//i.test(url)) {
        url = 'https://' + url;
    }
    return url.replace(/\/+$/, '');
}

export function normalizeWebdavBrowserFolder(folder?: string): string {
    if (!folder || !folder.trim()) {
        return '/';
    }
    const trimmed = folder.trim().replace(/\/+$/, '');
    if (!trimmed || trimmed === '/') {
        return '/';
    }
    return trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
}

function buildWebdavBrowserClient(options: Partial<WebdavSyncOptions> & { ha1?: string; [k: string]: any }) {
    const { authType: rawAuthType, headers, password, remoteURL, token, username, ...otherConfig } = options;
    const normalizedURL = normalizeWebdavBrowserUrl(remoteURL || '');
    const authType = rawAuthType || AuthType.Password;
    const oauthToken =
        typeof token === 'string'
            ? token
                ? { access_token: token, token_type: 'Bearer' }
                : undefined
            : token;

    if ((authType === AuthType.Password && password) || (authType === AuthType.Token && oauthToken)) {
        return createClient(normalizedURL, {
            ...otherConfig,
            username,
            password,
            authType,
            token: oauthToken,
            headers: headers ? { ...headers } : undefined
        });
    }

    if (headers?.Authorization && authType !== AuthType.Digest) {
        return createClient(normalizedURL, {
            ...otherConfig,
            headers: { ...headers },
            authType: AuthType.None,
            username
        });
    }

    return createClient(normalizedURL, {
        ...otherConfig,
        headers: headers ? { ...headers } : undefined,
        authType: authType === AuthType.Password && !password ? AuthType.None : authType,
        username,
        password,
        token: oauthToken
    });
}

/**
 * Fetches available remote directories from the WebDAV server
 * so the user can pick the target folder from a selection list instead of typing paths manually.
 */
export async function listWebdavDirectories(options: Partial<WebdavSyncOptions>, currentFolder: string = '/'): Promise<WebdavDirectoryEntry[]> {
    const client = buildWebdavBrowserClient(options);
    const cleanCurrent = !currentFolder || currentFolder === '/' ? '' : normalisePath(currentFolder);
    const items = (await client.getDirectoryContents(cleanCurrent, { includeSelf: false, details: false })) as FileStat[];
    const prefix = cleanCurrent ? (cleanCurrent.startsWith('/') ? cleanCurrent : `/${cleanCurrent}`) : '';

    return (items || [])
        .filter((item) => item && item.type === 'directory' && item.basename)
        .map((item) => {
            const relPath = join(prefix || '/', item.basename);
            return {
                name: item.basename,
                path: relPath.startsWith('/') ? relPath : `/${relPath}`
            };
        })
        .sort((a, b) => a.name.localeCompare(b.name));
}

export async function createWebdavSubdirectory(options: Partial<WebdavSyncOptions>, folderPath: string): Promise<string> {
    const client = buildWebdavBrowserClient(options);
    const normalized = folderPath.startsWith('/') ? normalisePath(folderPath) : `/${normalisePath(folderPath)}`;
    await client.createDirectory(normalized, { recursive: true });
    return normalized;
}
