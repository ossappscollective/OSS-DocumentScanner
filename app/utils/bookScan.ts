import type { Quads } from 'plugin-nativeprocessor';

// Detector coordinates are in the oriented original's pixel space. Use the
// original bounds so preview downsampling never clips the outer edges.
export function bookCrops(width: number, height: number, rotation: number, detected: Quads, rightFirst: boolean): Quads {
    const [w, h] = rotation % 180 ? [height, width] : [width, height];
    if (!(w >= 2 && h >= 1)) return [];
    const cut = (x: number) => Math.max(1, Math.min(w - 1, Math.round(x > w / 5 && x < (4 * w) / 5 ? x : w / 2)));
    const left = detected?.length === 2 ? detected[0] : undefined;
    const a = cut(left?.[1]?.[0]);
    const b = cut(left?.[2]?.[0]);
    const pages: Quads = [
        [[0, 0], [a, 0], [b, h], [0, h]],
        [[a, 0], [w, 0], [w, h], [b, h]]
    ];
    return rightFirst ? pages.reverse() : pages;
}

// A preceding filter can change which baselines or fingers are detected.
// Reordering the pipeline can therefore invalidate OCR even at the same size.
export function invalidatesOCR(before: string, after: string) {
    const relevant = (chain: string) => {
        const tokens = (chain || '').split('|').filter(Boolean);
        let end = tokens.length;
        while (end > 0 && !['bookcurve', 'fingerfix'].includes(tokens[end - 1])) end--;
        return JSON.stringify([tokens.includes('smartzoom'), tokens.slice(0, end)]);
    };
    return relevant(before) !== relevant(after);
}

export const AUTO_BOOK_SPLIT = 'auto_book_split';
export const AUTO_BOOK_RTL = 'auto_book_rtl';

// Unlike the manual tool, never invent a center fold for an ordinary document.
export function automaticBookCrops(width: number, height: number, rotation: number, detected: Quads, rightFirst: boolean): Quads {
    const [w, h] = rotation % 180 ? [height, width] : [width, height];
    if (w <= h || h < 48 || detected?.length !== 2 || detected.some((q) => q?.length !== 4)) return [];
    const [left, right] = detected;
    const top = left[1]?.[0];
    const bottom = left[2]?.[0];
    const valid = (x: number) => Number.isFinite(x) && x > w / 5 && x < (4 * w) / 5;
    if (!valid(top) || !valid(bottom) || Math.abs(top - bottom) > w * 0.15) return [];
    if (top !== right[0]?.[0] || bottom !== right[3]?.[0]) return [];
    return bookCrops(width, height, rotation, detected, rightFirst);
}

// Keep the ordinary crop available for Restore without serializing it into the document.
export const originalBookCrops = new WeakMap<Quads, Quads>();
