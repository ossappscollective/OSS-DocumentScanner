import { AndroidActivityResultEventData, Application, ApplicationSettings, File, Utils, knownFolders, path } from '@nativescript/core';
import type { Dayjs } from 'dayjs';
import type { QRCodeSingleData } from 'plugin-nativeprocessor';
import { prefs } from '@shared/services/preferences';
import type { PKPass } from '~/models/PKPass';
import { documentsService } from '~/services/documents';
import { toBarcodeEncoding } from '~/utils/barcodeInput';
import {
    DEFAULT_SORT_ORDER,
    EVENT_DOCUMENT_ADDED,
    EVENT_DOCUMENT_DELETED,
    EVENT_DOCUMENT_PAGES_ADDED,
    EVENT_DOCUMENT_PAGE_DELETED,
    EVENT_DOCUMENT_PAGE_UPDATED,
    EVENT_DOCUMENT_RESTORED,
    EVENT_DOCUMENT_TRASHED,
    EVENT_DOCUMENT_UPDATED,
    SETTINGS_SORT_ORDER,
    SETTINGS_WALLET_CARDS,
    SETTINGS_WALLET_FAVORITES_ONLY
} from '~/utils/constants';
import { getBarcodeFormat, getCurrentPassPage } from '~/utils/pkpass';

// read by CardWalletQuickAccessService (App_Resources/cardwallet/Android) in the app files folder
const SNAPSHOT_FILE_NAME = 'wallet_cards.json';
const WALLET_ROLE_REQUEST_CODE = 6647;
const SNAPSHOT_EVENTS = [
    EVENT_DOCUMENT_ADDED,
    EVENT_DOCUMENT_UPDATED,
    EVENT_DOCUMENT_DELETED,
    EVENT_DOCUMENT_TRASHED,
    EVENT_DOCUMENT_RESTORED,
    EVENT_DOCUMENT_PAGES_ADDED,
    EVENT_DOCUMENT_PAGE_DELETED,
    EVENT_DOCUMENT_PAGE_UPDATED
];

interface WalletDocument {
    id: string;
    name?: string;
    favorite?: number;
    pages: { qrcode?: QRCodeSingleData[]; pkpass?: PKPass }[];
}

export interface WalletCardSnapshot {
    id: string;
    name: string;
    barcode: Pick<QRCodeSingleData, 'text' | 'format' | 'encoding'>;
}

function getCardBarcode(document: WalletDocument, now?: Dayjs): WalletCardSnapshot['barcode'] {
    // same code as the card view: the pass which is not over, else the first code of the photos
    const passPage = getCurrentPassPage(document.pages, now);
    if (passPage) {
        const barcode = passPage.pkpass.getAllBarcodes()[0];
        if (barcode) {
            const encoding = toBarcodeEncoding(barcode.messageEncoding);
            return { text: barcode.message, format: getBarcodeFormat(barcode), ...(encoding ? { encoding } : {}) };
        }
        return undefined;
    }
    const qrcode = document.pages.find((page) => page.qrcode?.length)?.qrcode[0];
    return qrcode && { text: qrcode.text, format: qrcode.format, ...(qrcode.encoding ? { encoding: qrcode.encoding } : {}) };
}

/** the cards of the system wallet and of the wallet page, with the code each shows */
export function getWalletCards<T extends WalletDocument>(documents: T[], favoritesOnly: boolean, now?: Dayjs): { document: T; barcode: WalletCardSnapshot['barcode'] }[] {
    return documents
        .filter((document) => !favoritesOnly || document.favorite === 1)
        .map((document) => ({ document, barcode: getCardBarcode(document, now) }))
        .filter((card) => card.barcode?.text?.length > 0);
}

export function buildWalletSnapshot(documents: WalletDocument[], favoritesOnly: boolean, now?: Dayjs): WalletCardSnapshot[] {
    return getWalletCards(documents, favoritesOnly, now).map(({ barcode, document }) => ({ id: document.id, name: document.name ?? '', barcode }));
}

function findWalletDocuments() {
    // same order as the card list: favorites first, then the user sort
    return documentsService.documentRepository.findDocuments({ order: ApplicationSettings.getString(SETTINGS_SORT_ORDER, DEFAULT_SORT_ORDER) });
}

export async function loadWalletCards() {
    return getWalletCards(await findWalletDocuments(), ApplicationSettings.getBoolean(SETTINGS_WALLET_FAVORITES_ONLY, false));
}

function getSnapshotFile() {
    return File.fromPath(path.join(knownFolders.documents().path, SNAPSHOT_FILE_NAME));
}

export async function writeWalletSnapshot() {
    if (!__ANDROID__ || !CARD_APP || !ApplicationSettings.getBoolean(SETTINGS_WALLET_CARDS, false)) {
        return;
    }
    const cards = buildWalletSnapshot(await findWalletDocuments(), ApplicationSettings.getBoolean(SETTINGS_WALLET_FAVORITES_ONLY, false));
    // a file read while it is written does not parse: the service then shows no card until the next request
    await getSnapshotFile().writeText(JSON.stringify({ version: 1, cards }));
}

export async function clearWalletSnapshot() {
    const file = getSnapshotFile();
    if (File.exists(file.path)) {
        await file.remove();
    }
}

let writeTimer: ReturnType<typeof setTimeout>;
function scheduleWalletSnapshot() {
    // a change often comes as several events
    clearTimeout(writeTimer);
    writeTimer = setTimeout(() => writeWalletSnapshot().catch((error) => console.error('writeWalletSnapshot', error, error.stack)), 500);
}

let updatesStarted = false;
/** keeps the wallet snapshot in step with the cards, to call once the documents service started */
export function startWalletSnapshotUpdates() {
    if (!__ANDROID__ || !CARD_APP) {
        return;
    }
    // the services start again when the app comes back after an exit
    if (!updatesStarted) {
        updatesStarted = true;
        SNAPSHOT_EVENTS.forEach((eventName) => documentsService.on(eventName, scheduleWalletSnapshot));
        prefs.on(`key:${SETTINGS_SORT_ORDER}`, scheduleWalletSnapshot);
    }
    scheduleWalletSnapshot();
}

export function isWalletRoleAvailable() {
    return __ANDROID__ && CARD_APP && com.akylas.cardwallet.wallet.WalletRole.isAvailable(Utils.android.getApplicationContext());
}

export function isWalletRoleHeld() {
    return __ANDROID__ && CARD_APP && com.akylas.cardwallet.wallet.WalletRole.isHeld(Utils.android.getApplicationContext());
}

/** shows the cards to the system wallet, then asks to become the default wallet: resolves once the user answered */
export async function enableWalletCards() {
    if (!__ANDROID__ || !CARD_APP) {
        return;
    }
    const context = Utils.android.getApplicationContext();
    ApplicationSettings.setBoolean(SETTINGS_WALLET_CARDS, true);
    // the role only lists apps with an enabled wallet service
    com.akylas.cardwallet.wallet.WalletRole.setServiceEnabled(context, true);
    await writeWalletSnapshot();
    if (com.akylas.cardwallet.wallet.WalletRole.isHeld(context)) {
        return;
    }
    return new Promise<void>((resolve) => {
        const onActivityResult = (data: AndroidActivityResultEventData) => {
            if (data.requestCode === WALLET_ROLE_REQUEST_CODE) {
                Application.android.off(Application.android.activityResultEvent, onActivityResult);
                resolve();
            }
        };
        Application.android.on(Application.android.activityResultEvent, onActivityResult);
        Application.android.startActivity.startActivityForResult(com.akylas.cardwallet.wallet.WalletRole.createRequestIntent(context), WALLET_ROLE_REQUEST_CODE);
    });
}

export async function disableWalletCards() {
    if (!__ANDROID__ || !CARD_APP) {
        return;
    }
    ApplicationSettings.setBoolean(SETTINGS_WALLET_CARDS, false);
    com.akylas.cardwallet.wallet.WalletRole.setServiceEnabled(Utils.android.getApplicationContext(), false);
    await clearWalletSnapshot();
}

export function openDefaultAppsSettings() {
    if (!__ANDROID__) {
        return;
    }
    const intent = new android.content.Intent(android.provider.Settings.ACTION_MANAGE_DEFAULT_APPS_SETTINGS);
    Application.android.startActivity.startActivity(intent);
}
