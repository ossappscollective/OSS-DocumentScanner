import dayjs from 'dayjs';
import { describe, expect, it } from 'vitest';
import { PKPass } from '~/models/PKPass';
import { groupPassTrips } from './passTrips';

function boarding(id: string, start: string, origin: string, destination: string, extra: Record<string, unknown> = {}) {
    const pass = new PKPass('id', id);
    pass.passData = {
        formatVersion: 1,
        relevantDate: start,
        boardingPass: {
            primaryFields: [
                { key: 'origin', value: origin },
                { key: 'destination', value: destination }
            ]
        },
        ...extra
    } as any;
    return { id, pkpass: pass };
}

const now = dayjs('2026-12-21T12:00:00Z');

describe('groupPassTrips', () => {
    // the passes of a trip are one per passenger
    const pages = [
        boarding('a1', '2026-12-20T09:21:00Z', 'GRENOBLE', 'LYON PART DIEU'),
        boarding('a2', '2026-12-20T09:21:00Z', 'GRENOBLE', 'LYON PART DIEU'),
        boarding('b1', '2026-12-25T13:28:00Z', 'SAINT-PIERRE DES CORPS', 'LYON PART DIEU'),
        boarding('b2', '2026-12-25T13:28:00Z', 'SAINT-PIERRE DES CORPS', 'LYON PART DIEU'),
        boarding('b3', '2026-12-25T13:28:00Z', 'SAINT-PIERRE DES CORPS', 'LYON PART DIEU'),
        boarding('c1', '2026-12-25T17:16:00Z', 'LYON PART DIEU', 'GRENOBLE')
    ];

    it('groups the passes of the same date and route into a trip', () => {
        const trips = groupPassTrips(pages, 'en', now);
        expect(trips.map((trip) => trip.pageIndexes)).toEqual([[0, 1], [2, 3, 4], [5]]);
    });

    it('titles a trip with its route', () => {
        expect(groupPassTrips(pages, 'en', now).map((trip) => trip.title)).toEqual(['GRENOBLE → LYON PART DIEU', 'SAINT-PIERRE DES CORPS → LYON PART DIEU', 'LYON PART DIEU → GRENOBLE']);
    });

    it('tells the trips which are over', () => {
        expect(groupPassTrips(pages, 'en', now).map((trip) => trip.isPast)).toEqual([true, false, false]);
    });

    it('keeps two trips of the same route on different dates apart', () => {
        const trips = groupPassTrips([boarding('x', '2026-12-25T13:28:00Z', 'A', 'B'), boarding('y', '2026-12-26T13:28:00Z', 'A', 'B')], 'en', now);
        expect(trips.map((trip) => trip.pageIndexes)).toEqual([[0], [1]]);
    });

    it('keeps the index of the page in the card, whatever the pages without pass', () => {
        const trips = groupPassTrips([{ id: 'photo' }, pages[0], { id: 'photo2' }, pages[1]], 'en', now);
        expect(trips.map((trip) => trip.pageIndexes)).toEqual([[1, 3]]);
    });

    it('is the date at which a trip starts', () => {
        expect(groupPassTrips(pages, 'en', now)[1].start).toBe(dayjs('2026-12-25T13:28:00Z').valueOf());
    });

    it('is nothing for a card without pass', () => {
        expect(groupPassTrips([{ id: 'photo' }], 'en', now)).toEqual([]);
    });
});

describe('trip ends', () => {
    it('has the origin and the destination of a trip', () => {
        const [trip] = groupPassTrips([boarding('a', '2026-12-20T09:21:00Z', 'GRENOBLE', 'LYON PART DIEU')], 'en', now);
        expect(trip).toMatchObject({ from: 'GRENOBLE', to: 'LYON PART DIEU' });
    });

    it('has no ends for a pass which is not a trip', () => {
        const pass = new PKPass('id', 'x');
        pass.passData = { formatVersion: 1, expirationDate: '2027-01-01T00:00:00Z', generic: { primaryFields: [{ key: 'name', value: 'Peter' }] } } as any;
        const [trip] = groupPassTrips([{ id: 'x', pkpass: pass }], 'en', now);
        expect(trip.from).toBeUndefined();
        expect(trip.to).toBeUndefined();
    });
});
