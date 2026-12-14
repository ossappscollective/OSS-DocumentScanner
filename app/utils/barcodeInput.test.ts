import { describe, expect, it } from 'vitest';
import { BARCODE_FORMATS } from './barcodeFormats';
import { barcodeWidthToDips, getBarcodeInputRule, sanitizeBarcodeInput, sanitizeBarcodeWidth, toBarcodeEncoding } from './barcodeInput';

describe('sanitizeBarcodeInput', () => {
    it('keeps only digits and the length of an EAN-13', () => {
        expect(sanitizeBarcodeInput(BARCODE_FORMATS.EAN_13, '590 1234-123457 99')).toBe('5901234123457');
    });
    it('writes Code39 in capitals and drops what it cannot encode', () => {
        expect(sanitizeBarcodeInput(BARCODE_FORMATS.CODE_39, 'ab-12 é*')).toBe('AB-12 ');
    });
    it('only allows the start and stop letters of Codabar', () => {
        expect(sanitizeBarcodeInput(BARCODE_FORMATS.CODABAR, 'a123-4e')).toBe('A123-4');
    });
    it('keeps any text for QR codes', () => {
        expect(sanitizeBarcodeInput(BARCODE_FORMATS.QR_CODE, 'https://example.com/é')).toBe('https://example.com/é');
    });
    it('keeps printable ASCII for Code128', () => {
        expect(sanitizeBarcodeInput(BARCODE_FORMATS.CODE_128, 'aé~\n')).toBe('a~');
    });
});

describe('getBarcodeInputRule', () => {
    it('asks for a number keyboard for numeric formats only', () => {
        expect(getBarcodeInputRule(BARCODE_FORMATS.ITF).numeric).toBe(true);
        expect(getBarcodeInputRule(BARCODE_FORMATS.CODE_128).numeric).toBe(false);
        expect(getBarcodeInputRule('unknown').numeric).toBe(false);
    });
});

describe('sanitizeBarcodeWidth', () => {
    it('reads a width in mm', () => {
        expect(sanitizeBarcodeWidth('25')).toBe(25);
    });
    it('accepts a comma as decimal separator', () => {
        expect(sanitizeBarcodeWidth('32,5')).toBe(32.5);
    });
    it('is undefined (automatic size) when empty or not a number', () => {
        expect(sanitizeBarcodeWidth('')).toBeUndefined();
        expect(sanitizeBarcodeWidth(undefined)).toBeUndefined();
        expect(sanitizeBarcodeWidth('abc')).toBeUndefined();
    });
    it('keeps the width between 10 and 100 mm', () => {
        expect(sanitizeBarcodeWidth('2')).toBe(10);
        expect(sanitizeBarcodeWidth('500')).toBe(100);
    });
});

describe('barcodeWidthToDips', () => {
    it('converts mm to dips at 160 dips per inch', () => {
        expect(barcodeWidthToDips(25.4)).toBeCloseTo(160);
        expect(barcodeWidthToDips(25)).toBeCloseTo(157.48, 1);
    });
    it('is undefined without a width', () => {
        expect(barcodeWidthToDips(undefined)).toBeUndefined();
    });
});

describe('toBarcodeEncoding', () => {
    it('reads the name of an encoding whatever its case', () => {
        expect(toBarcodeEncoding('iso-8859-1')).toBe('ISO-8859-1');
        expect(toBarcodeEncoding('utf-8')).toBe('UTF-8');
    });
    it('is undefined (automatic) for a name the app does not offer', () => {
        expect(toBarcodeEncoding('windows-1252')).toBeUndefined();
        expect(toBarcodeEncoding('')).toBeUndefined();
        expect(toBarcodeEncoding(undefined)).toBeUndefined();
    });
});
