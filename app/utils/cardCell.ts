import dayjs from 'dayjs';
import type { Item } from '~/components/list/Item';
import { documentHasPKPassData, getCurrentPassPage } from '~/utils/pkpass';
import { pickCardColor } from '~/utils/cardColors';
import { lc } from '~/helpers/locale';
import { isEInk } from '~/helpers/theme';
import { getCardStatus } from '~/utils/cardStatus';
import { isAutoName } from '~/utils/documentCell';

export type CardVariant = '' | 'photo' | 'pkpass';

/** the template of a card: a template never changes structure, so each kind of card has its own */
export function getCardVariant(item?: Item): CardVariant {
    if (!item?.doc) {
        return '';
    }
    if (documentHasPKPassData(item.doc)) {
        return 'pkpass';
    }
    return item.doc.pages[0]?.imagePath ? 'photo' : '';
}

export function getCardDisplay(item: Item) {
    const { doc } = item;
    const page = getCurrentPassPage(doc.pages) ?? doc.pages[0];
    const autoName = isAutoName(doc.name, doc.createdDate);
    return {
        page,
        hasImage: !!page?.imagePath,
        hasCode: !!page?.qrcode?.length,
        hasStatus: getCardStatus(doc.extra, { expiration: lc('expire_on'), balance: lc('balance') }).length > 0,
        autoName,
        label: autoName ? dayjs(doc.createdDate).format('ll') : doc.name,
        cardColor: isEInk ? null : pickCardColor(doc.extra?.color, [page?.extra?.color, ...(page?.colors ?? [])])
    };
}
