import { describe, expect, it } from 'vitest';
import { stripTechnicalNoise, toWebdavError } from './errorMessages';

describe('stripTechnicalNoise', () => {
    it('extracts title from HTML responses', () => {
        const html = '<!DOCTYPE html><html><head><title>401 Unauthorized</title></head><body><p>Details</p></body></html>';
        expect(stripTechnicalNoise(html)).toBe('401 Unauthorized');
    });

    it('strips exception prefixes and stack traces', () => {
        const raw = 'java.net.UnknownHostException: Unable to resolve host "cloud.example.com"\n at okhttp3.internal.connection.RealConnection.connect(RealConnection.kt:123)';
        expect(stripTechnicalNoise(raw)).toBe('Unable to resolve host "cloud.example.com"');

        expect(stripTechnicalNoise("TypeError: Cannot read properties of undefined")).toBe('Cannot read properties of undefined');
    });
});

describe('toWebdavError', () => {
    it('returns webdav error message for 401 Unauthorized', () => {
        const res = toWebdavError({ statusCode: 401, message: '<html><title>401 Unauthorized</title></html>' });
        expect(res.title).toBe('webdav_error_auth_title');
        expect(res.message).toBe('webdav_error_401');
    });

    it('includes the path hint on 403 and 404 when URL context is provided', () => {
        const forbidden = toWebdavError({ statusCode: 403, message: '403 Forbidden' }, 403, {
            url: 'https://cloud.example.com/dav/scan.pdf',
            method: 'PUT'
        });
        expect(forbidden.title).toBe('webdav_error_access_title');
        expect(forbidden.message).toContain('/dav/scan.pdf');

        const notFound = toWebdavError({ statusCode: 404, message: 'Not Found' }, 404, {
            url: 'https://cloud.example.com/dav/MissingFolder'
        });
        expect(notFound.title).toBe('webdav_error_not_found_title');
        expect(notFound.message).toContain('/dav/MissingFolder');
    });

    it('maps 405 and 507 status codes', () => {
        expect(toWebdavError({ statusCode: 405, message: 'Method Not Allowed' }).message).toBe('webdav_error_405');
        expect(toWebdavError({ statusCode: 507, message: 'Insufficient Storage' }).message).toBe('webdav_error_storage_full');
    });

    it('falls back to general server configuration message for network and cryptic technical errors', () => {
        const dnsRes = toWebdavError(new Error('java.net.UnknownHostException: Unable to resolve host "invalid.host"'));
        expect(dnsRes.title).toBe('webdav_error');
        expect(dnsRes.message).toBe('webdav_error_general');

        const crypticRes = toWebdavError(new Error("Cannot read properties of undefined (reading 'toString')"));
        expect(crypticRes.message).toBe('webdav_error_general');
    });
});
