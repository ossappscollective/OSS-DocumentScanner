import { describe, expect, it, vi } from 'vitest';

vi.mock('~/services/api', () => ({ request: vi.fn() }));
vi.mock('./auth/digest', () => ({ generateDigestAuthHeader: vi.fn(), parseDigestAuth: vi.fn() }));

import { prepareRequestOptions } from './request';

const context = { headers: { Authorization: 'Basic abc' }, remoteURL: 'http://localhost:8181' } as any;

describe('prepareRequestOptions', () => {
    // a cached GET response makes iOS add If-None-Match to the next request of the same url: wsgidav answers 412 to a PROPFIND
    it('ignores the native cache by default', () => {
        const options = prepareRequestOptions({ url: 'http://localhost:8181/a', method: 'PROPFIND' as any }, context, {});
        expect(options.cachePolicy).toBe('ignoreCache');
    });

    it('keeps the cache policy asked by the caller', () => {
        const options = prepareRequestOptions({ url: 'http://localhost:8181/a', method: 'GET' }, context, { cachePolicy: 'noCache' } as any);
        expect(options.cachePolicy).toBe('noCache');
    });
});
