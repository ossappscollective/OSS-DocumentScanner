import dayjs from 'dayjs';
import { describe, expect, it, vi } from 'vitest';

vi.mock('~/services/documents', () => ({ documentsService: {} }));

import { PKBarcodeFormat, PKPass } from '~/models/PKPass';
import { buildWalletSnapshot, getWalletCards } from './wallet';

// The cards the system wallet shows: a wrong pick here shows a code the card view does not show.

const now = dayjs('2026-12-21T12:00:00Z');

function passPage(id: string, passData: any) {
    const pass = new PKPass('pass-' + id, id);
    pass.passData = { formatVersion: 1, ...passData };
    return { id, pkpass: pass };
}

describe('buildWalletSnapshot', () => {
    it('gives the first code of a card', () => {
        const documents = [{ id: 'doc1', name: 'Gym', favorite: 1, pages: [{ id: 'p1', qrcode: [{ text: '1234567', format: 'Code128', encoding: 'UTF-8' as const }] }] }];
        expect(buildWalletSnapshot(documents, false, now)).toEqual([{ id: 'doc1', name: 'Gym', barcode: { text: '1234567', format: 'Code128', encoding: 'UTF-8' } }]);
    });

    it('takes the code of the first page which has one', () => {
        const documents = [
            {
                id: 'doc1',
                name: 'Library',
                favorite: 0,
                pages: [
                    { id: 'photo', qrcode: [] },
                    { id: 'back', qrcode: [{ text: '978020137962', format: 'EAN-13' }] }
                ]
            }
        ];
        expect(buildWalletSnapshot(documents, false, now)[0].barcode).toEqual({ text: '978020137962', format: 'EAN-13' });
    });

    it('skips a card without code', () => {
        const documents = [
            { id: 'photo', name: 'Photo', favorite: 0, pages: [{ id: 'p1' }] },
            { id: 'empty', name: 'Empty', favorite: 0, pages: [{ id: 'p2', qrcode: [{ text: '', format: 'QRCode' }] }] }
        ];
        expect(buildWalletSnapshot(documents, false, now)).toEqual([]);
    });

    it('keeps only favorites when asked, in the given order', () => {
        const card = (id: string, favorite: number) => ({ id, name: id, favorite, pages: [{ id: 'p' + id, qrcode: [{ text: id, format: 'QRCode' }] }] });
        const documents = [card('fav1', 1), card('fav2', 1), card('other', 0)];
        expect(buildWalletSnapshot(documents, true, now).map((card) => card.id)).toEqual(['fav1', 'fav2']);
        expect(buildWalletSnapshot(documents, false, now).map((card) => card.id)).toEqual(['fav1', 'fav2', 'other']);
    });

    it('gives an empty name to a card without name', () => {
        const documents = [{ id: 'doc1', name: undefined, favorite: 0, pages: [{ id: 'p1', qrcode: [{ text: 'abc', format: 'QRCode' }] }] }];
        expect(buildWalletSnapshot(documents, false, now)[0].name).toBe('');
    });

    it('draws a pass with the renderer name of its format and its encoding', () => {
        const documents = [
            {
                id: 'flight',
                name: 'Flight',
                favorite: 0,
                pages: [passPage('p1', { generic: {}, barcodes: [{ format: PKBarcodeFormat.PDF417, message: 'M1DOE/JOHN', messageEncoding: 'iso-8859-1' }] })]
            }
        ];
        expect(buildWalletSnapshot(documents, false, now)[0].barcode).toEqual({ text: 'M1DOE/JOHN', format: 'PDF417', encoding: 'ISO-8859-1' });
    });

    it('drops an encoding of a pass the renderer does not offer', () => {
        const documents = [
            { id: 'flight', name: 'Flight', favorite: 0, pages: [passPage('p1', { generic: {}, barcode: { format: PKBarcodeFormat.QR, message: 'abc', messageEncoding: 'windows-1252' } })] }
        ];
        expect(buildWalletSnapshot(documents, false, now)[0].barcode).toEqual({ text: 'abc', format: 'QRCode' });
    });

    it('shows the pass which is not over on a card with several', () => {
        const boarding = (id: string, relevantDate: string) => passPage(id, { boardingPass: {}, relevantDate, barcodes: [{ format: PKBarcodeFormat.QR, message: id, messageEncoding: 'utf-8' }] });
        const documents = [{ id: 'trip', name: 'Trip', favorite: 0, pages: [boarding('past', '2026-12-20T09:21:00Z'), boarding('next', '2026-12-25T14:28:00Z')] }];
        expect(buildWalletSnapshot(documents, false, now)[0].barcode.text).toBe('next');
    });

    it('skips a pass without barcode', () => {
        const documents = [{ id: 'ticket', name: 'Ticket', favorite: 0, pages: [passPage('p1', { eventTicket: {} })] }];
        expect(buildWalletSnapshot(documents, false, now)).toEqual([]);
    });
});

describe('getWalletCards', () => {
    it('keeps the document of each card for the wallet page', () => {
        const gym = { id: 'doc1', name: 'Gym', favorite: 1, pages: [{ id: 'p1', qrcode: [{ text: '1234567', format: 'Code128' }] }] };
        const library = { id: 'doc2', name: 'Library', favorite: 0, pages: [{ id: 'p2', qrcode: [] }] };
        expect(getWalletCards([gym, library], false, now)).toEqual([{ document: gym, barcode: { text: '1234567', format: 'Code128' } }]);
    });
});
