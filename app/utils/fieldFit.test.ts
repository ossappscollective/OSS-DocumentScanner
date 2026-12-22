import { describe, expect, it } from 'vitest';
import { getSharedValueSize } from './fieldFit';

describe('getSharedValueSize', () => {
    it('keeps the full size for values which fit', () => {
        expect(getSharedValueSize(['PARIS', 'LYON'], 150, 32)).toBe(32);
    });

    it('is the size at which the longest word of the values fits the width', () => {
        const size = getSharedValueSize(['SAINT-PIERRE DES CORPS', 'LYON PART DIEU'], 130, 32);
        expect(size).toBeLessThan(32);
        // 12 characters of the longest word at about 0.62 of the size
        expect(size * 0.62 * 12).toBeLessThanOrEqual(130);
    });

    it('is one size for all the values, the one the most demanding needs', () => {
        const together = getSharedValueSize(['SAINT-PIERRE DES CORPS', 'LYON'], 130, 32);
        expect(together).toBe(getSharedValueSize(['SAINT-PIERRE DES CORPS'], 130, 32));
        expect(together).toBeLessThan(getSharedValueSize(['LYON'], 130, 32));
    });

    it('gets smaller when the text needs more than 2 lines', () => {
        const long = 'AAAA BBBB CCCC DDDD EEEE FFFF GGGG HHHH';
        expect(getSharedValueSize([long], 130, 32)).toBeLessThan(getSharedValueSize(['AAAA BBBB'], 130, 32));
    });

    it('is bigger in a bigger width', () => {
        expect(getSharedValueSize(['SAINT-PIERRE DES CORPS'], 200, 32)).toBeGreaterThan(getSharedValueSize(['SAINT-PIERRE DES CORPS'], 130, 32));
    });

    it('does not go under the half of the size', () => {
        expect(getSharedValueSize(['ABCDEFGHIJKLMNOPQRSTUVWXYZ'], 50, 32)).toBe(16);
    });

    it('has nothing to fit without a value', () => {
        expect(getSharedValueSize([], 130, 32)).toBe(32);
        expect(getSharedValueSize(['', undefined], 130, 32)).toBe(32);
    });
});
