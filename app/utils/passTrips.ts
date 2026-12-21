import dayjs, { type Dayjs } from 'dayjs';
import type { PKPass } from '~/models/PKPass';
import { getPKPassDisplayName, getPassDates, isPassOver } from './pkpass';

export interface PassTrip {
    key: string;
    /** the indexes in the card of the passes of the trip, one per passenger */
    pageIndexes: number[];
    start?: number;
    title: string;
    /** the ends of a trip: a pass with two primary fields */
    from?: string;
    to?: string;
    isPast: boolean;
}

function getPrimaryValues(pass: PKPass, lang: string) {
    return (pass.getPassStructure()?.primaryFields ?? []).map((field) => pass.formatFieldValue(field, lang)).filter(Boolean);
}

function getTripTitle(pass: PKPass, lang: string) {
    const values = getPrimaryValues(pass, lang);
    return values.length ? values.join(' → ') : getPKPassDisplayName(pass);
}

/** the passes of a card by trip: the ones with the same date and route are the passengers of a trip. The pages without pass are left out */
export function groupPassTrips(pages: { pkpass?: PKPass }[], lang: string, now: Dayjs = dayjs()): PassTrip[] {
    const trips = new Map<string, PassTrip>();
    pages.forEach((page, pageIndex) => {
        if (!page.pkpass) {
            return;
        }
        const { end, start } = getPassDates(page.pkpass);
        const date = [start, end].find(Number.isFinite);
        const title = getTripTitle(page.pkpass, lang);
        const key = `${date ?? ''}|${title}`;
        const trip = trips.get(key);
        if (trip) {
            trip.pageIndexes.push(pageIndex);
        } else {
            const ends = getPrimaryValues(page.pkpass, lang);
            const [from, to] = ends.length === 2 ? ends : [];
            trips.set(key, { key, pageIndexes: [pageIndex], start: date, title, from, to, isPast: isPassOver(page.pkpass, now) });
        }
    });
    return [...trips.values()];
}
