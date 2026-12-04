import { describe, expect, it } from 'vitest';
import { languageScript, normalizeLanguage, normalizeLanguages, tesseractCode } from './languages';

describe('normalizeLanguage', () => {
    it('keeps the primary language of a BCP-47 tag', () => {
        expect(normalizeLanguage('fr')).toBe('fr');
        expect(normalizeLanguage('fr-FR')).toBe('fr');
        expect(normalizeLanguage('en-US')).toBe('en');
        expect(normalizeLanguage('pt_BR')).toBe('pt');
        expect(normalizeLanguage('PT-pt')).toBe('pt');
    });

    it('picks the Chinese script from the script or the region', () => {
        expect(normalizeLanguage('zh')).toBe('zh-Hans');
        expect(normalizeLanguage('zh-Hans')).toBe('zh-Hans');
        expect(normalizeLanguage('zh_CN')).toBe('zh-Hans');
        expect(normalizeLanguage('zh-Hant')).toBe('zh-Hant');
        expect(normalizeLanguage('zh-TW')).toBe('zh-Hant');
        expect(normalizeLanguage('zh_HK')).toBe('zh-Hant');
        expect(normalizeLanguage('zh-Hant-CN')).toBe('zh-Hant');
    });

    it('keeps the script of the languages written in two', () => {
        expect(normalizeLanguage('sr')).toBe('sr');
        expect(normalizeLanguage('sr-Cyrl-RS')).toBe('sr');
        expect(normalizeLanguage('sr-Latn')).toBe('sr-Latn');
        expect(normalizeLanguage('uz-Cyrl')).toBe('uz-Cyrl');
    });

    it('reads the Tesseract codes', () => {
        expect(normalizeLanguage('fra')).toBe('fr');
        expect(normalizeLanguage('eng')).toBe('en');
        expect(normalizeLanguage('vie')).toBe('vi');
        expect(normalizeLanguage('heb')).toBe('he');
        expect(normalizeLanguage('chi_sim')).toBe('zh-Hans');
        expect(normalizeLanguage('chi_tra')).toBe('zh-Hant');
        expect(normalizeLanguage('chi_tra_vert')).toBe('zh-Hant');
        expect(normalizeLanguage('jpn_vert')).toBe('ja');
        expect(normalizeLanguage('deu_frak')).toBe('de');
        expect(normalizeLanguage('srp_latn')).toBe('sr-Latn');
        expect(normalizeLanguage('aze_cyrl')).toBe('az-Cyrl');
        expect(normalizeLanguage('ell')).toBe('el');
    });

    it('merges the old and alternative codes', () => {
        expect(normalizeLanguage('iw')).toBe('he');
        expect(normalizeLanguage('in')).toBe('id');
        expect(normalizeLanguage('no')).toBe('nb');
        expect(normalizeLanguage('no-NO')).toBe('nb');
        expect(normalizeLanguage('nob')).toBe('nb');
        expect(normalizeLanguage('nor')).toBe('nb');
        expect(normalizeLanguage('zho')).toBe('zh-Hans');
        expect(normalizeLanguage('vi-VT')).toBe('vi');
        expect(normalizeLanguage('ars-SA')).toBe('ar');
        expect(normalizeLanguage('yue-Hant')).toBe('yue');
    });

    it('lets an unknown language through, and an empty one gives nothing', () => {
        expect(normalizeLanguage('xx-YY')).toBe('xx');
        expect(normalizeLanguage('  ')).toBe('');
        expect(normalizeLanguage('')).toBe('');
    });
});

describe('normalizeLanguages', () => {
    it('removes the duplicates and the empty ones, keeps the order', () => {
        expect(normalizeLanguages(['fr-FR', 'en', 'fra', '', 'en-GB', 'zh_TW'])).toEqual(['fr', 'en', 'zh-Hant']);
    });
});

describe('language data', () => {
    it('gives the script and the Tesseract traineddata', () => {
        expect(languageScript('ja')).toBe('japanese');
        expect(languageScript('ru')).toBe('cyrillic');
        expect(languageScript('xx')).toBe('other');
        expect(tesseractCode('vi')).toBe('vie');
        expect(tesseractCode('zh-Hans')).toBe('chi_sim');
        expect(tesseractCode('he')).toBe('heb');
        expect(tesseractCode('zgh')).toBeUndefined();
        expect(tesseractCode('xx')).toBeUndefined();
    });
});
