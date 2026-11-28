import { describe, expect, it, vi } from 'vitest';

vi.mock('@nativescript-community/md5', () => ({
    calculateMD5: vi.fn((s: string) => s)
}));

import { AuthType } from '~/webdav';
import {
    createWebdavClientFromConfig,
    createWebdavConfig,
    normalizeRemoteFolder,
    normalizeWebdavUrl
} from './Webdav';

describe('normalizeWebdavUrl', () => {
    it('automatically appends /seafdav for seafile hosts without a path', () => {
        expect(normalizeWebdavUrl('seafile.example.com')).toBe('https://seafile.example.com/seafdav');
        expect(normalizeWebdavUrl('https://seafile.example.com/')).toBe('https://seafile.example.com/seafdav');
    });

    it('preserves existing /dav or /seafdav paths and strips trailing slash', () => {
        expect(normalizeWebdavUrl('https://seafile.example.com/dav/')).toBe('https://seafile.example.com/dav');
        expect(normalizeWebdavUrl('https://seafile.example.com/dav/0-inbox/')).toBe(
            'https://seafile.example.com/dav/0-inbox'
        );
        expect(normalizeWebdavUrl('https://seafile.example.com/seafdav/')).toBe('https://seafile.example.com/seafdav');
    });

    it('appends /seafdav when forceSeafile=true on a custom domain', () => {
        expect(normalizeWebdavUrl('cloud.example.edu', true)).toBe('https://cloud.example.edu/seafdav');
    });

    it('preserves non-seafile custom WebDAV paths', () => {
        expect(normalizeWebdavUrl('https://nextcloud.example.com/remote.php/dav/files/user/')).toBe(
            'https://nextcloud.example.com/remote.php/dav/files/user'
        );
    });
});

describe('normalizeRemoteFolder', () => {
    it('normalizes empty, whitespace, and trailing slashes consistently', () => {
        expect(normalizeRemoteFolder(undefined)).toBe('/');
        expect(normalizeRemoteFolder('')).toBe('/');
        expect(normalizeRemoteFolder('   ')).toBe('/');
        expect(normalizeRemoteFolder('/')).toBe('/');
        expect(normalizeRemoteFolder('Scans/')).toBe('/Scans');
        expect(normalizeRemoteFolder(' /My Library/Scans/ ')).toBe('/My Library/Scans');
    });
});

describe('createWebdavConfig and createWebdavClientFromConfig', () => {
    it('preserves Basic Authorization header when restarting a saved password config without raw password', () => {
        const saved = createWebdavConfig({
            remoteURL: 'https://seafile.example.com/dav/',
            remoteFolder: '0-inbox/',
            username: 'alice',
            password: 'secret',
            authType: AuthType.Password
        });
        expect(saved.remoteURL).toBe('https://seafile.example.com/dav');
        expect(saved.remoteFolder).toBe('/0-inbox');
        expect(saved.headers?.Authorization).toMatch(/^Basic /);

        const client = createWebdavClientFromConfig(saved);
        expect(client.context.headers.Authorization).toBe(saved.headers.Authorization);
    });

    it('builds valid Bearer Authorization header for token auth without clobbering it to undefined', () => {
        const saved = createWebdavConfig({
            remoteURL: 'https://cloud.example.com/dav',
            remoteFolder: '/Scans',
            authType: AuthType.Token,
            token: 'my-secret-token'
        });
        expect(saved.headers?.Authorization).toBe('Bearer my-secret-token');

        const client = createWebdavClientFromConfig(saved);
        expect(client.context.headers.Authorization).toBe('Bearer my-secret-token');
    });

    it('clears stale Authorization header when switching to AuthType.None', () => {
        const saved = createWebdavConfig({
            remoteURL: 'https://cloud.example.com/dav',
            remoteFolder: '/Scans',
            authType: AuthType.None,
            headers: { Authorization: 'Basic stale' }
        });
        expect(saved.headers?.Authorization).toBeUndefined();
    });
});
