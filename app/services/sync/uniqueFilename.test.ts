import { describe, expect, it } from 'vitest';
import { resolveUniqueFilename } from './uniqueFilename';

describe('resolveUniqueFilename', () => {
    it('returns the base name unchanged when not taken', () => {
        expect(resolveUniqueFilename('26-11-18_SCAN_12-40', ['other.pdf'], '.pdf')).toBe('26-11-18_SCAN_12-40');
    });

    it('appends _001, _002 when filename already exists in takenNames', () => {
        const existing = ['26-11-18_SCAN_12-40.pdf', '26-11-18_SCAN_12-40_001.pdf'];
        expect(resolveUniqueFilename('26-11-18_SCAN_12-40', existing, '.pdf')).toBe('26-11-18_SCAN_12-40_002');
    });

    it('matches taken filenames case-insensitively and handles baseName with extension', () => {
        const existing = ['Report.PDF'];
        expect(resolveUniqueFilename('report.pdf', existing, '.pdf')).toBe('report_001');
    });
});
