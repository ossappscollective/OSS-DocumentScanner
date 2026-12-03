import { AuthType, Headers, createClient, createContext } from '~/webdav';
import { getStat } from '~/webdav/operations/stat';

export interface WebdavSyncOptions {
    remoteURL: string;
    username?: string;
    password?: string;
    remoteFolder: string;
    authType: AuthType;
    token?: string;
    headers?: Headers;
}

/**
 * Normalizes a WebDAV URL (adds default https:// scheme if missing and strips trailing slashes).
 */
export function normalizeWebdavUrl(rawUrl: string): string {
    if (!rawUrl || !rawUrl.trim()) {
        return '';
    }
    let url = rawUrl.trim();
    if (!/^https?:\/\//i.test(url)) {
        url = 'https://' + url;
    }
    return url.replace(/\/+$/, '');
}

export function normalizeRemoteFolder(folder?: string): string {
    if (!folder || !folder.trim()) {
        return '/';
    }
    const trimmed = folder.trim().replace(/\/+$/, '');
    if (!trimmed || trimmed === '/') {
        return '/';
    }
    return trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
}

export function createWebdavClientFromConfig(options: Partial<WebdavSyncOptions> & { ha1?: string; [k: string]: any }) {
    const { authType: rawAuthType, headers, password, remoteURL, token, username, ...otherConfig } = options;
    const normalizedURL = normalizeWebdavUrl(remoteURL || '');
    const authType = rawAuthType || AuthType.Password;
    const oauthToken = token ? (typeof token === 'string' ? { access_token: token, token_type: 'Bearer' } : token) : undefined;

    const hasFreshCredentials = (authType === AuthType.Password && !!password) || (authType === AuthType.Token && !!oauthToken);
    // Reuse saved Authorization header when raw secrets are omitted so setupAuth does not overwrite it
    const reuseSavedAuthHeader = !hasFreshCredentials && !!headers?.Authorization && authType !== AuthType.Digest;
    const clientOptions = {
        ...otherConfig,
        username,
        headers: headers ? { ...headers } : undefined,
        authType: reuseSavedAuthHeader || (authType === AuthType.Password && !password) ? AuthType.None : authType,
        ...(reuseSavedAuthHeader ? {} : { password, token: oauthToken })
    };
    return createClient(normalizedURL, clientOptions);
}

export async function testWebdavConnection({ authType = null, headers, password, remoteFolder, remoteURL, token, username }: Partial<WebdavSyncOptions>): Promise<boolean> {
    try {
        const normalizedURL = normalizeWebdavUrl(remoteURL || '');
        if (!normalizedURL) {
            return false;
        }
        const client = createWebdavClientFromConfig({
            authType: authType || AuthType.Password,
            headers,
            password,
            remoteFolder,
            remoteURL: normalizedURL,
            token,
            username
        });
        // Use getStat directly instead of exists() so HTTP 404 or non-WebDAV HTML responses
        // actually fail the connection test instead of returning false and being ignored.
        await getStat(client.context, '/', { cachePolicy: 'noCache' });
        return true;
    } catch (error) {
        console.error(error, error?.stack);
        return false;
    }
}

export function createWebdavConfig({ authType = AuthType.Password, password, remoteFolder, remoteURL, token, username, ...otherProps }: WebdavSyncOptions) {
    const normalizedURL = normalizeWebdavUrl(remoteURL);
    const normalizedFolder = normalizeRemoteFolder(remoteFolder);
    const context = createContext(normalizedURL, { username, password, authType, token: token ? { access_token: token, token_type: 'Bearer' } : undefined });
    const headers =
        authType === AuthType.None
            ? {}
            : password || token || !otherProps.headers
              ? context.headers
              : { ...otherProps.headers };
    return {
        remoteURL: normalizedURL,
        username,
        remoteFolder: normalizedFolder,
        authType,
        token,
        ...otherProps,
        headers,
        ha1: context.ha1 || context.digest?.ha1
    };
}
