import { lc } from '@nativescript-community/l';
import { AndroidActivityNewIntentEventData, Application, Color, Frame, Utils, View } from '@nativescript/core';
import { throttle } from '@nativescript/core/utils';
import { showError } from '@shared/utils/showError';
import { navigate } from '@shared/utils/svelte/ui';
import { documentsService } from '~/services/documents';
import { ocrService } from '~/services/ocr';
import { securityService } from '~/services/security';
import { copyOCRToClipboard, getOCRFromCamera, goToDocumentView, importAndScanImageOrPdfFromUris, importPKPassFromUris, onStartCam, requestStoragePermission } from './index.common';
import { showBottomSheet } from '@nativescript-community/ui-bottomsheet/svelte';
import { screenHeightDips } from '@shared/variables';

export * from './index.common';

export { onBackButton } from '@shared/utils/ui';

export function showToast(text: string) {
    android.widget.Toast.makeText(Utils.android.getApplicationContext(), text, android.widget.Toast.LENGTH_SHORT).show();
}

export function showToolTip(tooltip: string, view?: View) {
    android.widget.Toast.makeText(Utils.android.getApplicationContext(), tooltip, android.widget.Toast.LENGTH_SHORT).show();
}

async function innerOnAndroidIntent(event: AndroidActivityNewIntentEventData) {
    if (__ANDROID__) {
        // DEV_LOG && console.log('innerOnAndroidIntent', Application.servicesStarted, securityService.validating);
        if (Application.servicesStarted !== true) {
            return Application.once('servicesStarted', () => innerOnAndroidIntent(event));
        }
        if (securityService.validating) {
            return securityService.once('validated', () => innerOnAndroidIntent(event));
        }
        try {
            const intent = event.intent as android.content.Intent;
            const action = intent.getAction();
            let uris: string[] = [];
            const pkpassUris: string[] = [];
            switch (action) {
                case 'android.intent.action.SEND':
                    const imageUri = intent.getParcelableExtra('android.intent.extra.STREAM') as android.net.Uri;
                    if (imageUri) {
                        const uri = imageUri.toString();
                        if (CARD_APP && isPKPassUri(intent, uri)) {
                            pkpassUris.push(uri);
                        } else {
                            uris.push(uri);
                        }
                    }
                    break;
                case 'android.intent.action.VIEW':
                    const uri = intent.getData();
                    DEV_LOG && console.log('uris', uri);
                    if (uri) {
                        const uriStr = uri.toString();
                        if (CARD_APP && isPKPassUri(intent, uriStr)) {
                            pkpassUris.push(uriStr);
                        } else {
                            uris.push(uriStr);
                        }
                    }
                    break;
                case 'android.intent.action.SEND_MULTIPLE':
                    const imageUris = intent.getParcelableArrayListExtra('android.intent.extra.STREAM') as java.util.ArrayList<android.net.Uri>;
                    if (imageUris) {
                        for (let index = 0; index < imageUris.size(); index++) {
                            const uri = imageUris.get(index).toString();
                            if (CARD_APP && isPKPassUri(intent, uri)) {
                                pkpassUris.push(uri);
                            } else {
                                uris.push(uri);
                            }
                        }
                    }
                    break;
                case 'com.akylas.documentscanner.OPEN_CAMERA':
                    setTimeout(() => {
                        onStartCam();
                    }, 0);
                    break;
                case 'com.akylas.documentscanner.OCR_CAMERA_CLIPBOARD':
                    setTimeout(async () => {
                        if (ocrService.downloadedLanguages.length === 0) {
                            showToast(lc('ocr_missing_languages'));
                            return;
                        }
                        const result = await getOCRFromCamera();
                        DEV_LOG && console.log('result', result);
                        if (result) {
                            copyOCRToClipboard(result.text);
                            showToast(lc('copied'));
                        } else {
                            showToast(lc('no_document_found'));
                        }
                    }, 0);
                    break;
                case 'android.intent.action.MAIN':
                    const extras = intent.getExtras();
                    const bundleAction = extras?.getString('action');
                    switch (bundleAction) {
                        case 'view':
                            const id = extras?.getString('id');
                            DEV_LOG && console.log('intent android.intent.action.MAIN view', id);
                            if (id) {
                                const document = await documentsService.documentRepository.get(id);
                                // a wallet card or a shortcut can outlive its card
                                if (document && !document.trashedDate) {
                                    goToDocumentView(document);
                                }
                            }
                            break;
                        case 'wallet':
                            // from the system wallet: the card the user picked there, if any. Once more from the wallet page keeps it
                            if (CARD_APP && Frame.topmost()?.currentPage?.id !== 'walletView') {
                                const page = (await import('~/components/wallet/WalletView.svelte')).default;
                                navigate({ page, props: { selectedId: extras.getString('id') } });
                            }
                            break;
                    }
                    break;
            }
            if (__ANDROID__ && uris.length) {
                DEV_LOG && console.log('innerOnAndroidIntent uris', action, uris);
                const needsStoragePermission = uris.find((d) => d.startsWith('file://'));
                if (needsStoragePermission) {
                    await requestStoragePermission();
                    uris = uris.map((u) => {
                        if (u.startsWith('file://')) {
                            const newUri = androidx.core.content.FileProvider.getUriForFile(
                                Utils.android.getApplicationContext(),
                                __APP_ID__ + '.provider',
                                new java.io.File(u.replace('file://', ''))
                            );
                            return newUri?.toString() || u;
                        } else {
                            return u;
                        }
                    });
                }
            }
            if (CARD_APP && pkpassUris.length) {
                await importPKPassFromUris({ uris: pkpassUris });
            }
            if (uris.length) {
                await importAndScanImageOrPdfFromUris({ uris });
            }
        } catch (error) {
            showError(error);
        }
    }
}

function isPKPassUri(intent: android.content.Intent, uri: string): boolean {
    const mimeType = intent.getType();
    if (mimeType) {
        const mimeTypeLower = mimeType.toLowerCase();
        if (mimeTypeLower.includes('pkpass') || mimeTypeLower.includes('espass')) {
            return true;
        }
    }
    // Check file extension as fallback
    const uriLower = uri.toLowerCase();
    return uriLower.endsWith('.pkpass') || uriLower.endsWith('.espass');
}
export const onAndroidNewItent = throttle(async function onAndroidNewItent(event: AndroidActivityNewIntentEventData) {
    DEV_LOG && console.log('onAndroidNewItent', Application.servicesStarted, securityService.validating);
    innerOnAndroidIntent(event);
}, 500);

// TODO: move to a plugin
export async function pickColor(color: Color | string, options: { alpha?: boolean; anchor?: View } = {}) {
    const view = (await import('@shared/components/ColorPicker.svelte')).default;
    return showBottomSheet({
        view,
        // backgroundOpacity: 1,
        skipCollapsedState: true,
        props: {
            color,
            mode: 'grid',
            height: screenHeightDips * 0.8,
            alphaSupport: false
        }
    });
}
