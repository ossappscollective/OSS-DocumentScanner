import { lc } from '@nativescript-community/l';
import dayjs from 'dayjs';
import { ExtraFieldType } from '~/models/OCRDocument';
import { EXTRA_PAPERLESS_ID_KEY } from '~/services/sync/paperless/PaperlessNgxPDFSyncService';

/** the fields the user gave to a card: the other keys of its extra are data of the app. `label` is the name to show: a name template (expire_on...) is translated */
export function getExtraFields(extra: Record<string, unknown>) {
    const source = extra || {};
    return Object.keys(source)
        .filter((key) => key !== 'color' && key !== 'pkpass' && key !== EXTRA_PAPERLESS_ID_KEY && typeof source[key] === 'object')
        .map((key) => {
            const extra: any = source[key];
            return { name: key, label: extra.kind ? lc(extra.kind) : key, extra };
        });
}

export function formatExtraValue(extra) {
    return extra?.type === ExtraFieldType.Date ? dayjs(extra.value).format(extra.format || 'LL') : (extra?.value ?? '');
}
