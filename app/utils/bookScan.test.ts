import { describe, expect, it } from 'vitest';
import { automaticBookCrops, bookCrops, invalidatesOCR } from './bookScan';

describe('book scans', () => {
    it('only splits a landscape spread at a valid shared seam', () => {
        const pair = bookCrops(900, 600, 0, [], false);
        pair[0][1][0] = pair[1][0][0] = 415;
        pair[0][2][0] = pair[1][3][0] = 470;
        expect(automaticBookCrops(900, 600, 0, pair, false)).toEqual(pair);
        expect(automaticBookCrops(600, 900, 90, pair, true)).toEqual([pair[1], pair[0]]);
        expect(automaticBookCrops(900, 600, 90, pair, false)).toEqual([]);
        expect(automaticBookCrops(900, 600, 0, [], true)).toEqual([]);
        pair[1][0][0]++;
        expect(automaticBookCrops(900, 600, 0, pair, true)).toEqual([]);
    });

    it('keeps a slanted fold and original bounds for rotated RTL spreads', () => {
        const detected = bookCrops(800, 600, 0, [], false);
        detected[0][1][0] = 355;
        detected[0][2][0] = 430;
        const [right, left] = bookCrops(600, 800, 270, detected, true);
        expect(right).toEqual([[355, 0], [800, 0], [800, 600], [430, 600]]);
        expect(left).toEqual([[0, 0], [355, 0], [430, 600], [0, 600]]);
        right[0][0] = 360;
        expect(left[1][0]).toBe(355);
    });

    it('uses the same midpoint for both sides and rejects degenerate images', () => {
        expect(bookCrops(701, 300, 180, [], false).map(q => q[0][0])).toEqual([0, 351]);
        expect(bookCrops(1, 300, 0, [], false)).toEqual([]);
    });

    it('invalidates OCR when resizing or changing the input to a geometric filter', () => {
        expect(invalidatesOCR('smartzoom', '')).toBe(true);
        expect(invalidatesOCR('deshadow|bookcurve', 'bookcurve|deshadow')).toBe(true);
        expect(invalidatesOCR('fingerfix', 'cleanpaper|fingerfix')).toBe(true);
        expect(invalidatesOCR('bookcurve', 'bookcurve|tablegrid')).toBe(false);
        expect(invalidatesOCR('color', 'deshadow')).toBe(false);
    });
});
