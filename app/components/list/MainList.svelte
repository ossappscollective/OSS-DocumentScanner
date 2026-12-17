<script context="module" lang="ts">
    import { Template } from '@nativescript-community/svelte-native/components';
    import { NativeViewElementNode } from '@nativescript-community/svelte-native/dom';
    import { CollectionView } from '@nativescript-community/ui-collectionview';
    import { Img } from '@nativescript-community/ui-image';
    import { createNativeAttributedString } from '@nativescript-community/ui-label';
    import { showBottomSheet } from '@nativescript-community/ui-bottomsheet/svelte';
    import { confirm } from '@nativescript-community/ui-dialogs';
    import { VerticalPosition } from '@nativescript-community/ui-popover';
    import { isCatalyst, windowCommandEvent } from '@shared/utils/window';
    import { setContextMenu } from '@nativescript-community/ui-menu';
    import {
        AnimationDefinition,
        Application,
        ApplicationSettings,
        Color,
        EventData,
        Frame,
        NavigatedData,
        Observable,
        ObservableArray,
        Page,
        ProxyViewContainer,
        StackLayout,
        View
    } from '@nativescript/core';
    import { AndroidActivityBackPressedEventData } from '@nativescript/core/application/application-interfaces';
    import { debounce, throttle } from '@nativescript/core/utils';
    import { OptionType } from '@shared/components/OptionSelect.svelte';
    import { prefs } from '@shared/services/preferences';
    import { showError } from '@shared/utils/showError';
    import { showSnack } from '@shared/utils/ui';
    import { closeModal, fade, goBack, navigate } from '@shared/utils/svelte/ui';
    import { onDestroy, onMount } from 'svelte';
    import { type Writable, writable } from 'svelte/store';
    import type { AppBar } from '@nativescript-community/ui-appbar';
    import type { MenuItem } from '@nativescript-community/ui-menu';
    import { appIcon } from '~/utils/appIcons';
    import { type RowPosition, updateRowPositions } from '~/utils/groupedRows';
    import type { Item } from '~/components/list/Item';
    import CardsEmpty from '~/components/list/CardsEmpty.svelte';
    import FolderCell from '~/components/list/FolderCell.svelte';
    import { optionsToMenuItems } from '~/utils/appMenu';
    import EditNameActionBar from '~/components/common/EditNameActionBar.svelte';
    import { lc, lcp, lp } from '~/helpers/locale';
    import { getRealTheme, isDarkTheme, isEInk, onThemeChanged } from '~/helpers/theme';
    import { getCardAccent } from '~/utils/cardColors';
    import { DocFolder, OCRDocument, OCRPage } from '~/models/OCRDocument';
    import {
        DocumentAddedEventData,
        DocumentDeletedEventData,
        DocumentFolderAddedEventData,
        DocumentMovedFolderEventData,
        DocumentPageUpdatedEventData,
        DocumentUpdatedEventData,
        FolderDeletedEventData,
        FolderUpdatedEventData,
        documentsService
    } from '~/services/documents';
    import { buildFolderName } from '~/services/folderUtils';
    import { syncService, syncServicesStore } from '~/services/sync';
    import { SERVICES_SYNC_COLOR, SERVICES_SYNC_MASK } from '~/services/sync/types';
    import { getSyncedServices } from '~/utils/documentCell';
    import { getSelectionBarStyle } from '~/utils/selectionBar';
    import {
        BOTTOM_BUTTON_OFFSET,
        DEFAULT_FOLDER_VIEW_STYLE,
        DEFAULT_NB_COLUMNS,
        DEFAULT_NB_COLUMNS_LANDSCAPE,
        DEFAULT_SHOW_EMPTY_FOLDERS,
        DEFAULT_SORT_ORDER,
        DEFAULT_TRASH_ENABLED,
        DEFAULT_VIEW_STYLE,
        EVENT_DOCUMENT_ADDED,
        EVENT_DOCUMENT_DELETED,
        EVENT_DOCUMENT_MOVED_FOLDER,
        EVENT_DOCUMENT_PAGE_DELETED,
        EVENT_DOCUMENT_PAGE_UPDATED,
        EVENT_DOCUMENT_RESTORED,
        EVENT_DOCUMENT_TRASHED,
        EVENT_DOCUMENT_UPDATED,
        EVENT_FOLDER_ADDED,
        EVENT_FOLDER_DELETED,
        EVENT_FOLDER_UPDATED,
        EVENT_STATE,
        EVENT_SYNC_STATE,
        SETTINGS_FOLDER_VIEW_STYLE,
        SETTINGS_NB_COLUMNS,
        SETTINGS_NB_COLUMNS_LANDSCAPE,
        SETTINGS_SHOW_EMPTY_FOLDERS,
        SETTINGS_SORT_ORDER,
        SETTINGS_TRASH_ENABLED,
        SETTINGS_VIEW_STYLE,
        SHEET_PAN_SOFT_INPUT_MODE
    } from '~/utils/constants';
    import {
        deleteDocumentsWithConfirm,
        deleteOriginalImages,
        detectOCR,
        getExportMenu,
        goToDocumentView,
        goToFolderView,
        importAndScanImage,
        onAndroidNewItent,
        onBackButton,
        pickColor,
        promptForText,
        recompressImages,
        showImagePopoverMenu,
        showPDFPopoverMenu,
        showSettings,
        transformPages,
        tryCatchFunction
    } from '~/utils/ui';
    import { sortByKey } from '~/utils/utils.common';
    import { colors, fontScale, fonts, isLandscape, onFolderBackgroundColorChanged, onFontScaleChanged, startOnCam, windowInset } from '~/variables';
    import { CollectionViewWithSwipeMenu } from '@nativescript-community/ui-collectionview-swipemenu';

    type Subscription = [Pick<Observable, 'on' | 'off'>, string, (event: any) => void];

    export type { Item };
</script>

<script lang="ts">
    // technique for only specific properties to get updated on store change
    $: ({ colorError, colorOnSurfaceVariant, colorPrimary, colorPrimaryContainer } = $colors);
    $: selectionBar = getSelectionBarStyle(__ANDROID__ && selecting, $colors);

    let folders: DocFolder[] = [];
    export let collectionViewOptions = {};
    export let contentPadding = 0;
    $: folderMargin = Math.max(0, 16 - contentPadding);
    export let documents: ObservableArray<Item> = null;
    export let folderItems: ObservableArray<Item> = null;
    let showNoDocument = false;
    let mounted = false;
    let page: NativeViewElementNode<Page>;
    export let collectionView: NativeViewElementNode<CollectionView | CollectionViewWithSwipeMenu>;
    let foldersCollectionView: NativeViewElementNode<CollectionView>;
    // let lottieView: NativeViewElementNode<LottieView>;
    export let fabHolder: NativeViewElementNode<StackLayout> = null;
    let searchTimer: ReturnType<typeof setTimeout>;
    let appBar: NativeViewElementNode<AppBar>;

    export let folder: DocFolder = null;
    export let title: string;
    export let modal: boolean = false;
    // iOS has no FAB: `primary` goes to the bottom toolbar, the others to the "+" menu of the bar
    export let actions: { text: string; icon: string; primary?: boolean; onTap: () => void }[] = [];
    export let itemTemplateSelector = (viewStyle, item?: Item) => item?.type || 'default';
    export let viewStyles: { [k: string]: { name: string; icon?: string; type?: string; boxType?: string } };
    export let folderViewStyles: { [k: string]: { name: string; icon?: string; type?: string; boxType?: string } } = {};
    const sortKeys: { [k: string]: { name: string; icon?: string; type?: string; key?: string } } = {
        name: { name: lc('name') },
        createdDate: { name: lc('date') },
        useCount: { name: lc('most_used') }
    };
    export let onlyForImport = false;
    export let isTrash = false;
    export let viewStyleChanged = (oldValue, newValue) => newValue !== oldValue;
    export let sortOrder = ApplicationSettings.getString(SETTINGS_SORT_ORDER, DEFAULT_SORT_ORDER);
    export let syncEnabled = syncService.enabled;
    export let viewStyle: string = ApplicationSettings.getString(SETTINGS_VIEW_STYLE, DEFAULT_VIEW_STYLE);
    export let folderViewStyle: string = ApplicationSettings.getString(SETTINGS_FOLDER_VIEW_STYLE, DEFAULT_FOLDER_VIEW_STYLE);

    export const getSyncColors = (item: Item) => getSyncedServices(item.doc._synced, $syncServicesStore, SERVICES_SYNC_MASK, SERVICES_SYNC_COLOR).map((service) => service.color);

    $: if ($syncServicesStore) {
        syncEnabled = syncService.enabled;
    }

    // the title of a folder starts with the folder icon of its rows, so the page reads as a folder.
    // iOS: the count is the small line next to the icon, the name is the subtitle of the bar (the big line under it)
    function getFolderFormattedTitle(current: DocFolder, glyphColor: string) {
        if (!current) {
            return null;
        }
        return createNativeAttributedString(
            {
                spans: [
                    { fontFamily: $fonts.mdi, fontSize: (__IOS__ ? 20 : 24) * $fontScale, color: glyphColor, text: 'mdi-folder-outline' },
                    { text: '  ' + (__IOS__ ? lcp('documents_count', current.count) : current.name), ...(__IOS__ ? { fontSize: 15 * $fontScale } : {}) }
                ]
            },
            undefined,
            undefined,
            undefined,
            undefined,
            1,
            true
        );
    }
    // the bar takes the tonal color of the folder, like the plate of a card
    $: folderAccent = folder?.color && !isEInk ? getCardAccent(folder.color, isDarkTheme(), colorPrimary) : null;
    $: folderTitle = getFolderFormattedTitle(folder, colorOnSurfaceVariant);

    let syncRunning = syncService.syncRunning;
    $: DEV_LOG && console.log('syncEnabled', syncEnabled);
    const trashEnabled = ApplicationSettings.getBoolean(SETTINGS_TRASH_ENABLED, DEFAULT_TRASH_ENABLED);

    let lastRefreshFilter = null;
    let showSearch = false;
    $: searching = !!lastRefreshFilter && showSearch;
    let loading = false;
    let refreshQueued = false;
    let queuedFilter: string;
    export let nbSelected = 0;
    $: selecting = nbSelected > 0;
    // Android: the selection bar is 8 shorter than the search bar it replaces, the list keeps its place
    $: selectionBarGap = __ANDROID__ && selecting && !folder && !isTrash && !onlyForImport ? 8 : 0;
    // read by the cells, which are not children of this component: the list of the current page, not a global
    export let selectionMode: Writable<boolean> = writable(false);
    $: selectionMode.set(selecting);
    // iOS cells do not lay out again when their content changes: the visible ones are bound again to leave or enter selection mode
    let wasSelecting = false;
    $: if (__IOS__ && wasSelecting !== selecting) {
        wasSelecting = selecting;
        setTimeout(() => refreshVisibleItems());
    }
    let editingTitle = false;
    export let nbColumns = writable(1);
    export let updateColumns = function (isLandscape, orientationChanged: boolean = false) {
        $nbColumns = isLandscape ? ApplicationSettings.getNumber(SETTINGS_NB_COLUMNS_LANDSCAPE, DEFAULT_NB_COLUMNS_LANDSCAPE) : ApplicationSettings.getNumber(SETTINGS_NB_COLUMNS, DEFAULT_NB_COLUMNS);
    };
    $: if (mounted) updateColumns($isLandscape, true);
    $: colWidth = 100 / $nbColumns + '%';
    // $: DEV_LOG && console.log('nbColumns', nbColumns);
    // $: DEV_LOG && console.log('colWidth', colWidth);

    const onNbColumnsPreferenceChanged = () => updateColumns($isLandscape);
    prefs.on(`key:${SETTINGS_NB_COLUMNS}`, onNbColumnsPreferenceChanged);
    prefs.on(`key:${SETTINGS_NB_COLUMNS_LANDSCAPE}`, onNbColumnsPreferenceChanged);
    const onShowEmptyFoldersChanged = () => refreshFolders();
    prefs.on(`key:${SETTINGS_SHOW_EMPTY_FOLDERS}`, onShowEmptyFoldersChanged);

    // Animate FAB visibility when selection changes
    $: if (fabHolder?.nativeView) {
        fabHolder.nativeView.animate({
            opacity: selecting ? 0 : 1,
            duration: 200
        });
    }

    // rows are grouped: the first and last of a run have the outer corners. After an item is inserted or removed in place at `index`,
    // only the rows next to it can change place: those are bound again, the others are left alone
    function updatePositions(index?: number) {
        if (documents) {
            const getItem = (position: number) => documents.getItem(position);
            const changed = index === undefined ? updateRowPositions(getItem, documents.length) : updateRowPositions(getItem, documents.length, index - 1, index + 1);
            changed.forEach((position) => documents.setItem(position, documents.getItem(position)));
        }
    }

    export async function refresh(force = true, filter?: string) {
        // DEV_LOG && console.log('refresh', force, filter);
        if ((!force && lastRefreshFilter === filter) || !documentsService.started) {
            return;
        }
        // the data can change while loading (many documents moved one after the other): run again once it is done
        if (loading) {
            refreshQueued = true;
            queuedFilter = filter;
            return;
        }
        // DEV_LOG && console.log('refresh1', force, filter);
        lastRefreshFilter = filter;
        nbSelected = 0;
        loading = true;
        try {
            // DEV_LOG && console.log('MainList', 'refresh', folder, filter, sortOrder);
            let r;
            if (isTrash) {
                r = await documentsService.documentRepository.findTrashedDocuments();
            } else {
                r = await documentsService.documentRepository.findDocuments({ filter, folder, omitThoseWithFolders: true, order: sortOrder });
                await refreshFolders(filter, false);
            }
            const items: Item[] = (!isTrash && folderItems.length ? (folderViewStyle === 'vertical' ? [...folderItems] : [{ type: 'folders', selected: false }]) : []).concat(
                r.map((doc) => ({ doc, selected: false }) as Item)
            );
            updateRowPositions((index) => items[index], items.length);
            documents = new ObservableArray(items);
            updateNoDocument();
        } catch (error) {
            showError(error);
        } finally {
            loading = false;
            if (refreshQueued) {
                refreshQueued = false;
                void refresh(true, queuedFilter);
            }
        }
    }

    // `updateList` false: the caller builds the whole list itself, the current one must not be changed
    const refreshFolders = tryCatchFunction(async (filter: string = lastRefreshFilter, updateList = true) => {
        try {
            folders = filter?.length ? [] : await documentsService.folderRepository.findFolders(folder);
            const showEmpty = ApplicationSettings.getBoolean(SETTINGS_SHOW_EMPTY_FOLDERS, DEFAULT_SHOW_EMPTY_FOLDERS);
            // DEV_LOG && console.log('folders', JSON.stringify(folders));
            folderItems = new ObservableArray(
                folders
                    .filter((f) => showEmpty || f.count > 0)
                    .map(
                        (folder) =>
                            ({
                                folder,
                                type: 'folder',
                                selected: false
                            }) as any
                    )
            );
            if (documents && updateList) {
                if (folderViewStyle === 'horizontal') {
                    if (folderItems.length) {
                        if (documents.getItem(0)?.type !== 'folders') {
                            documents.splice(0, 0, { type: 'folders', selected: false });
                        } else {
                            documents.splice(0, 1, { type: 'folders', selected: false });
                        }
                    } else {
                        if (documents.getItem(0)?.type === 'folders') {
                            documents.splice(0, 1);
                        }
                    }
                } else {
                    const firstDocIndex = documents.findIndex((d) => !!d.doc);
                    if (firstDocIndex !== -1) {
                        documents.splice(0, firstDocIndex, ...folderItems);
                    } else {
                        documents.splice(0, documents.length, ...folderItems);
                    }
                }
                updatePositions();
                // the folders rows are part of the list: it can only be empty once they are gone
                updateNoDocument();
            }
        } catch (error) {
            showError(error);
        }
    });
    const refreshSimple = () => refresh();
    const refreshThrottle = debounce(refresh, 300);

    function updateNoDocument() {
        showNoDocument = (documents?.length ?? 0) === 0;
    }
    async function insertDocumentAtSortedIndex(event: DocumentAddedEventData) {
        try {
            if (!documents) {
                await refresh();
                return;
            }

            // Keep same query shape as refresh, but try to request only ids
            const ordered = await documentsService.documentRepository.findDocuments({
                filter: lastRefreshFilter,
                folder,
                omitThoseWithFolders: true,
                order: sortOrder,
                fields: ['id'] // ignored if repository does not support projection
            } as any);

            const orderedIds = ordered.map((d) => d.id);
            const sortedDocIndex = orderedIds.indexOf(event.doc.id);

            // Not in current filtered/sorted view => do not insert
            if (sortedDocIndex === -1) {
                updateNoDocument();
                return;
            }

            // Remove duplicate if already present
            const existingIndex = documents.findIndex((d) => d.doc?.id === event.doc.id);
            if (existingIndex !== -1) {
                documents.splice(existingIndex, 1);
                updatePositions(existingIndex);
            }

            // Find where documents start (works for both vertical/horizontal folder styles)
            const firstDocIndex = documents.findIndex((d) => !!d.doc);
            const docsStartIndex = firstDocIndex === -1 ? documents.length : firstDocIndex;

            const insertIndex = docsStartIndex + sortedDocIndex;
            documents.splice(insertIndex, 0, {
                doc: event.doc,
                selected: false
            } as Item);
            updatePositions(insertIndex);

            if (event.shouldFocus) {
                collectionView?.nativeElement?.scrollToIndex(insertIndex, false);
            }

            updateNoDocument();
        } catch (error) {
            showError(error);
            // fallback to full refresh if anything goes wrong
            refresh();
        }
    }

    function onDocumentAdded(event: DocumentAddedEventData) {
        // DEV_LOG && console.log('onDocumentAdded', event.doc.id, event.doc.folders, event.folder);
        if ((!event.folder && !folder) || folder?.name === event.folder?.name) {
            void insertDocumentAtSortedIndex(event);
        } else if (!folder && event.folder) {
            refreshFolders();
        }
    }

    function onDocumentMovedFolder(event: DocumentMovedFolderEventData) {
        // TODO: for now we refresh otherwise the order might be lost
        // DEV_LOG && console.log('onDocumentMovedFolder', folder?.id, event.folder?.id, event.oldFolderId, !!folder, folder?.id === event.oldFolderId, typeof folder?.id, typeof event.oldFolderId);
        if (!folder && (!event.folder || !event.oldFolderId)) {
            refresh();
        } else if (!!folder && (folder.id === event.folder?.id || folder.id === event.oldFolderId)) {
            refresh();
        }
    }

    function onDocumentUpdated(event: DocumentUpdatedEventData) {
        let index = -1;
        const doc = event.doc;
        documents?.some((d, i) => {
            if (d.doc && d.doc.id === doc.id) {
                index = i;
                return true;
            }
        });
        DEV_LOG && console.log('onDocumentUpdated', doc._synced, doc.id, index, doc.folders, doc.pages.length);
        if (index >= 0) {
            if (folder && doc.folders && doc.folders.indexOf(folder.id) === -1) {
                documents.splice(index, 1);
                updatePositions(index);
            } else {
                const item = documents?.getItem(index);
                if (item) {
                    // DEV_LOG && console.log('onDocumentUpdated1', [...event.changedProps], sortOrder, event.changedProps.has('name'), sortOrder.startsWith('name'));
                    if (event.changedProps.has('favorite') || (event.changedProps.has('name') && sortOrder.startsWith('name'))) {
                        refresh();
                    } else {
                        item.doc = event.doc;
                        documents.setItem(index, item);
                    }
                }
            }
            // refreshing the folders rebuilds their rows at the top of the list: the list jumps on each document a sync updates
            if (event.changedProps.has('folders')) {
                refreshFolders();
            }
        }
    }
    function onFolderAdded(event: DocumentFolderAddedEventData) {
        // DEV_LOG && console.log('onFolderAdded', event.folder);
        refreshFolders();
    }
    function onFolderUpdated(event: FolderUpdatedEventData) {
        // DEV_LOG && console.log('onFolderUpdated', event.folder);
        refreshFolders();
    }
    function onFolderDeleted(event: FolderDeletedEventData) {
        if (folder && event.folders.some((deletedFolder) => deletedFolder.id === folder.id)) {
            actionBarOnGoBack();
            return;
        }
        // documents kept out of the deleted folders are unfiled now: the whole list must be rebuilt
        refresh();
    }
    async function onDocumentsDeleted(event: DocumentDeletedEventData) {
        for (let i = 0; i < event.documents.length; i++) {
            const id = event.documents[i].id;
            const index = documents.findIndex((item) => item.doc && item.doc.id === id);
            if (index !== -1) {
                documents.splice(index, 1);
                updatePositions(index);
                if (nbSelected > 0) {
                    nbSelected = Math.max(nbSelected - 1, 0);
                }
            }
        }
        if (!isTrash) {
            refreshFolders();
        }
        updateNoDocument();
    }
    function getImageView(index: number) {
        const view = collectionView?.nativeView?.getViewForItemAtIndex(index);
        return view?.getViewById<Img>('imageView');
    }

    function onDocumentPageUpdated(event: DocumentPageUpdatedEventData) {
        // let index = -1;
        const document = event.doc;
        const index = documents?.findIndex((d) => d.doc && d.doc.id === document.id);
        if (index >= 0) {
            if (event.pageIndex === 0) {
                if (!!event.imageUpdated) {
                    const imageView = getImageView(index);
                    // DEV_LOG && console.log('list onDocumentPageUpdated image clean', index, imageView);
                    // const page = document.pages[event.pageIndex];
                    if (imageView) {
                        imageView?.updateImageUri();
                    } else if (__IOS__) {
                        collectionView?.nativeElement?.refreshVisibleItems();
                    }
                }
            }
            const item = documents?.getItem(index);
            if (item) {
                item.doc = document;
                documents.setItem(index, item);
            }
        }
    }
    function onSyncState(event: EventData & { state: 'running' | 'finished' }) {
        syncRunning = event.state === 'running';
    }

    function onSnackMessageAnimation({ animationArgs }: EventData & { animationArgs: AnimationDefinition[] }) {
        if (fabHolder) {
            const snackAnimation = animationArgs[0];
            animationArgs.push({
                duration: snackAnimation.duration,
                target: fabHolder.nativeView,
                translate: { x: 0, y: snackAnimation.translate.y === 0 ? -70 : 0 }
            });
        }
    }

    function onWindowCommand(event: EventData & { commandId: string }) {
        if (Frame.topmost()?.currentPage !== page?.nativeView) {
            return;
        }
        if (event.commandId === 'search') {
            appBar?.nativeView?.focusSearch();
        } else if (event.commandId === 'preferences') {
            openPreferences();
        }
    }

    let subscriptions: Subscription[] = [];
    onMount(() => {
        mounted = true;
        // load while the page transition runs: the cards are there when it ends
        if (documentsService.started) {
            refresh(false);
        }
        // DEV_LOG && console.log('MainList', 'onMount', documentsService.id, viewStyle);
        updateColumns($isLandscape);
        subscriptions = [
            [Application, 'snackMessageAnimation', onSnackMessageAnimation],
            [documentsService, EVENT_DOCUMENT_DELETED, onDocumentsDeleted]
        ];
        if (__IOS__) {
            subscriptions.push([Application, windowCommandEvent, onWindowCommand]);
        }
        if (__ANDROID__) {
            subscriptions.push([Application.android, Application.android.activityBackPressedEvent, onAndroidBackButton]);
        }
        if (!isTrash) {
            if (__ANDROID__) {
                subscriptions.push([Application.android, Application.android.activityNewIntentEvent, onAndroidNewItent]);
            }
            subscriptions.push(
                [documentsService, EVENT_DOCUMENT_PAGE_UPDATED, onDocumentPageUpdated],
                [documentsService, EVENT_DOCUMENT_PAGE_DELETED, onDocumentPageUpdated],
                [documentsService, EVENT_DOCUMENT_ADDED, onDocumentAdded],
                [documentsService, EVENT_DOCUMENT_UPDATED, onDocumentUpdated],
                [documentsService, EVENT_DOCUMENT_MOVED_FOLDER, onDocumentMovedFolder],
                [documentsService, EVENT_DOCUMENT_TRASHED, refreshSimple],
                [documentsService, EVENT_DOCUMENT_RESTORED, refreshSimple],
                [documentsService, EVENT_FOLDER_ADDED, onFolderAdded],
                [documentsService, EVENT_FOLDER_UPDATED, onFolderUpdated],
                [documentsService, EVENT_FOLDER_DELETED, onFolderDeleted],
                [syncService, EVENT_SYNC_STATE, onSyncState],
                [syncService, EVENT_STATE, refreshSimple]
            );
        }
        subscriptions.forEach(([emitter, eventName, handler]) => emitter.on(eventName, handler));
        if (__ANDROID__ && !isTrash) {
            const intent = Application.android['startIntent'];
            if (intent) {
                onAndroidNewItent({ intent } as any);
            }
        }
    });
    onDestroy(() => {
        DEV_LOG && console.log('MainList', 'onDestroy');
        prefs.off(`key:${SETTINGS_NB_COLUMNS}`, onNbColumnsPreferenceChanged);
        prefs.off(`key:${SETTINGS_NB_COLUMNS_LANDSCAPE}`, onNbColumnsPreferenceChanged);
        prefs.off(`key:${SETTINGS_SHOW_EMPTY_FOLDERS}`, onShowEmptyFoldersChanged);
        unsubscribeSyncServices();
        subscriptions.forEach(([emitter, eventName, handler]) => emitter.off(eventName, handler));
    });

    export let showActionButton = !startOnCam;

    export async function importDocument(importPDFs = true) {
        DEV_LOG && console.log('importDocument', importPDFs);
        try {
            await importAndScanImage({ folder, importPDFs });
        } catch (error) {
            showError(error);
        }
    }
    export async function importImages() {
        DEV_LOG && console.log('importImages');
        try {
            await importAndScanImage({ folder, importPDFs: false, forceGalleryPick: true });
        } catch (error) {
            showError(error);
        }
    }
    // let shown = false;
    function onNavigatedFrom() {
        covered = true;
    }
    async function onNavigatedTo(e: NavigatedData) {
        covered = false;
        if (refreshPending) {
            refreshPending = false;
            refreshLists();
        }
        // shown = true;
        DEV_LOG && console.log('onNavigatedTo', e.isBackNavigation, sortOrder);
        if (!e.isBackNavigation) {
            if (documentsService.started) {
                // already loaded while the page was opening
                refresh(false);
            } else {
                documentsService.once('started', refreshSimple);
            }
        } else if (sortOrder.startsWith('useCount')) {
            refresh();
        }
    }
    function setSelected(item: Item, selected: boolean) {
        if (!!item.selected === selected) {
            return;
        }
        const horizontalFolder = !!item.folder && folderViewStyle === 'horizontal';
        const items = horizontalFolder ? folderItems : documents;
        items?.some((current, index) => {
            if (item.folder ? current.folder !== item.folder : current !== item) {
                return false;
            }
            nbSelected += (selected ? 1 : -1) * (horizontalFolder ? current.folder.count : 1);
            current.selected = selected;
            items.setItem(index, current);
            return true;
        });
    }

    function getTotalNbDocuments() {
        if (folderViewStyle === 'horizontal') {
            return documents.length - 1; // -1 because the first the first item is actually the folders horizontal collectionview
        }
        return documents.length;
    }
    function getTotalNbDocumentsWithFolders() {
        if (folderViewStyle === 'horizontal') {
            return getTotalNbDocuments() + folderItems.length;
        }
        return getTotalNbDocuments();
    }
    function getDocumentsStartIndex() {
        if (folderViewStyle === 'horizontal') {
            return folderItems?.length > 0 ? 1 : 0; // 1 because the first the first item is actually the folders horizontal collectionview
        }
        return 0;
    }
    function setAllSelected(selected: boolean) {
        const startIndex = getDocumentsStartIndex();
        if (documents) {
            documents.splice(startIndex, documents.length - startIndex, ...documents.slice(startIndex).map((current) => ({ ...current, selected })));
        }
        if (folderItems) {
            folderItems.splice(0, folderItems.length, ...folderItems.map((current) => ({ ...current, selected })));
        }
    }
    function unselectAll() {
        nbSelected = 0;
        setAllSelected(false);
    }
    function selectAll() {
        let newCount = getTotalNbDocuments();
        folderItems?.forEach((current) => (newCount += current.folder.count));
        DEV_LOG && console.log('selectAll', documents.length);
        setAllSelected(true);
        nbSelected = newCount;
    }
    export function onItemLongPress(item: Item) {
        DEV_LOG && console.log('onItemLongPress', !!item.selected, item.folder);
        setSelected(item, !item.selected);
    }

    export let handleDocumentTap = async (doc: OCRDocument) => {
        await goToDocumentView(doc);
    };
    export let handleFolderTap = async (folder: DocFolder) => {
        await goToFolderView(folder);
    };
    const onItemTapFast = async function (item: Item) {
        try {
            if (selecting) {
                onItemLongPress(item);
            } else if (item.doc) {
                await handleDocumentTap(item.doc);
            } else if (item.folder) {
                await handleFolderTap(item.folder);
            }
        } catch (error) {
            showError(error);
        }
    };
    const onItemTapThrottled = throttle(onItemTapFast, 500);

    export const onItemTap = async function (item: Item) {
        if (selecting) {
            return onItemTapFast(item);
        }
        return onItemTapThrottled(item);
    };

    function onGoBack(data) {
        if (editingTitle) {
            if (data) {
                data.cancel = true;
            }
            editingTitle = false;
        } else if (appBar?.nativeView?.closeSearch()) {
            if (data) {
                data.cancel = true;
            }
        }
    }
    function actionBarOnGoBack() {
        if (modal) {
            closeModal();
        } else if (Frame.topmost().canGoBack()) {
            goBack();
        }
    }
    const onAndroidBackButton = (data: AndroidActivityBackPressedEventData) =>
        onBackButton(page?.nativeView, () => {
            DEV_LOG && console.log('onBackButton');
            if (selecting) {
                data.cancel = true;
                unselectAll();
            } else {
                onGoBack(data);
            }
        });

    async function fullscreenSelectedDocuments() {
        const component = (await import('~/components/FullScreenImageViewer.svelte')).default;
        navigate({
            page: component,
            // transition: __ANDROID__ ? SharedTransition.custom(new PageTransition(300, undefined, 10), {}) : undefined,
            props: {
                images: (await getSelectedDocuments()).reduce((acc, doc) => {
                    doc.pages.forEach((page) =>
                        acc.push({
                            image: page.imagePath,
                            // sharedTransitionTag: `document_${doc.id}_${page.id}`,
                            name: doc.name,
                            ...page
                        })
                    );
                    return acc;
                }, []),
                startPageIndex: 0
            }
        });
    }
    // `onlySelected` false: all the documents of the list, the folders being expanded
    async function getDocuments(onlySelected: boolean) {
        const result: OCRDocument[] = [];
        if (!documentsService.started) {
            return result;
        }
        const addItem = async (item: Item) => {
            if (onlySelected && !item.selected) {
                return;
            }
            if (item.doc) {
                result.push(item.doc);
            } else if (item.folder) {
                result.push(...(await documentsService.documentRepository.findDocuments({ folder: item.folder })));
            }
        };
        for (let index = getDocumentsStartIndex(); index < documents.length; index++) {
            await addItem(documents.getItem(index));
        }
        if (folderItems) {
            for (let index = 0; index < folderItems.length; index++) {
                await addItem(folderItems.getItem(index));
            }
        }
        return sortByKey(result, sortOrder);
    }
    export async function getSelectedDocuments() {
        return getDocuments(true);
    }
    export async function getAllDocuments() {
        return getDocuments(false);
    }

    async function getSelectedPagesAndPossibleSingleDocument(): Promise<[{ page: OCRPage; document: OCRDocument }[], OCRDocument, OCRDocument[]]> {
        const selected: { page: OCRPage; document: OCRDocument }[] = [];
        const docs = await getSelectedDocuments();
        docs.forEach((doc) => {
            selected.push(...doc.pages.map((page) => ({ page, document: doc })));
        });

        return [selected, docs.length === 1 ? docs[0] : undefined, docs];
    }
    async function toggleFavoriteSelectedDocuments() {
        const selectedDocs = await getSelectedDocuments();
        const allFavorite = selectedDocs.every((d) => d.favorite === 1);
        const newFavorite = allFavorite ? 0 : 1;
        for (const doc of selectedDocs) {
            await doc.save({ favorite: newFavorite }, false, false);
        }
        unselectAll();
        refresh();
    }
    async function deleteSelectedDocuments() {
        if (nbSelected > 0) {
            // the trash list only offers "delete permanently"
            return deleteDocumentsWithConfirm(await getSelectedDocuments());
        }
    }

    async function deleteSelectedDocumentsPermanently() {
        if (nbSelected > 0) {
            const result = await confirm({
                cancelButtonText: lc('cancel'),
                message: lcp('confirm_delete_permanently', nbSelected),
                okButtonText: lc('delete_permanently'),
                title: lc('delete_permanently')
            });
            if (result) {
                await documentsService.deleteDocuments(await getSelectedDocuments());
                return true;
            }
            return false;
        }
    }

    async function restoreSelectedDocuments() {
        if (nbSelected > 0) {
            await documentsService.restoreDocuments(await getSelectedDocuments());
            return true;
        }
    }

    function selectViewStyle(id: string) {
        const changed = viewStyleChanged(id, viewStyle);
        viewStyle = id;
        ApplicationSettings.setString(SETTINGS_VIEW_STYLE, viewStyle);
        updateColumns($isLandscape);
        if (changed) {
            collectionView?.nativeView.refresh();
        }
    }
    function selectFolderViewStyle(id: string) {
        const changed = id !== folderViewStyle;
        folderViewStyle = id;
        ApplicationSettings.setString(SETTINGS_FOLDER_VIEW_STYLE, folderViewStyle);
        if (changed) {
            refresh();
        }
    }
    function selectSortKey(id: string) {
        if (id === 'useCount') {
            // Most-used is always descending (most used first)
            sortOrder = 'useCount DESC';
        } else {
            const currentAscending = sortOrder.indexOf('ASC') !== -1;
            sortOrder = `${id} ${currentAscending ? 'ASC' : 'DESC'}`;
        }
        ApplicationSettings.setString(SETTINGS_SORT_ORDER, sortOrder);
        refreshThrottle();
    }
    function toggleAscending() {
        const currentKey = sortOrder.split(' ')[0];
        if (currentKey !== 'useCount') {
            sortOrder = `${currentKey} ${sortOrder.indexOf('ASC') !== -1 ? 'DESC' : 'ASC'}`;
            ApplicationSettings.setString(SETTINGS_SORT_ORDER, sortOrder);
            refreshThrottle();
        }
    }
    function getViewStyleItems(currentViewStyle: string): MenuItem[] {
        return Object.keys(viewStyles).map((key) => ({ title: viewStyles[key].name, checked: currentViewStyle === key, onSelect: () => selectViewStyle(key) }));
    }
    function getFolderStyleItems(currentFolderViewStyle: string): MenuItem[] {
        return Object.keys(folderViewStyles).map((key) => ({ title: folderViewStyles[key].name, checked: currentFolderViewStyle === key, onSelect: () => selectFolderViewStyle(key) }));
    }
    function getSortItems(currentSortOrder: string): MenuItem[] {
        return [
            ...Object.keys(sortKeys).map((key) => ({ title: sortKeys[key].name, checked: currentSortOrder.includes(key), onSelect: () => selectSortKey(key) })),
            { title: lc('ascending'), toggle: true, checked: currentSortOrder.indexOf('ASC') !== -1, onSelect: toggleAscending }
        ];
    }
    // the current sort, e.g. "Date, ascending" (the most used is always descending)
    function getSortSummary(currentSortOrder: string) {
        const key = Object.keys(sortKeys).find((sortKey) => currentSortOrder.includes(sortKey));
        const name = sortKeys[key]?.name;
        return key === 'useCount' ? name : `${name}, ${lc(currentSortOrder.indexOf('ASC') !== -1 ? 'sort.ascending' : 'sort.descending')}`;
    }
    function getViewOptionsMenu(currentViewStyle: string, currentFolderViewStyle: string, currentSortOrder: string): MenuItem[] {
        const folderItems = getFolderStyleItems(currentFolderViewStyle);
        return [
            { separator: true, title: lc('view_style') },
            ...getViewStyleItems(currentViewStyle),
            ...(folderItems.length > 1 ? [{ separator: true, title: lc('folder_view_style') }, ...folderItems] : []),
            { separator: true, title: lc('sort_by') },
            ...getSortItems(currentSortOrder)
        ];
    }
    // iOS: a system menu is as high as 60% of the screen at most and scrolls beyond, the sort is a submenu of the view style one
    function getIOSViewStyleItems(currentViewStyle: string, currentFolderViewStyle: string, currentSortOrder: string): MenuItem[] {
        const folderItems = getFolderStyleItems(currentFolderViewStyle);
        return [
            ...getViewStyleItems(currentViewStyle),
            ...(folderItems.length > 1 ? [{ separator: true, title: lc('folder_view_style') }, ...folderItems] : []),
            { separator: true },
            { title: lc('sort_by'), subtitle: getSortSummary(currentSortOrder), items: getSortItems(currentSortOrder) }
        ];
    }
    $: viewOptionsMenu = getViewOptionsMenu(viewStyle, folderViewStyle, sortOrder);

    async function syncDocuments() {
        try {
            if (syncEnabled) {
                syncService.syncDocuments({ bothWays: true, force: true });
            }
        } catch (error) {
            showError(error);
        }
    }
    // a page under another one is not laid out: refreshing its lists then (an orientation change...) breaks them when it comes back, they refresh when it is shown
    let covered = false;
    let refreshPending = false;
    function refreshLists() {
        foldersCollectionView?.nativeView?.refresh();
        collectionView?.nativeView?.refresh();
    }
    export const refreshCollectionView = debounce(() => {
        if (covered) {
            refreshPending = true;
            return;
        }
        refreshLists();
    }, 10);
    export const refreshVisibleItems = () => {
        foldersCollectionView?.nativeView?.refreshVisibleItems();
        collectionView?.nativeView?.refreshVisibleItems();
    };
    onThemeChanged(() => {
        foldersCollectionView?.nativeView?.refresh();
        collectionView?.nativeView?.refresh();
    });
    onFontScaleChanged(refreshVisibleItems);
    onFolderBackgroundColorChanged(refreshCollectionView);
    const unsubscribeSyncServices = syncServicesStore.subscribe(refreshVisibleItems);

    let lottieColors: { [keyPath: string]: Color };
    $: if (colorPrimaryContainer) {
        const darkColor = new Color(colorPrimaryContainer);
        const lightColor = getRealTheme() === 'light' ? darkColor.darken(10) : darkColor.lighten(10);
        lottieColors = { 'background|**': darkColor, 'full|**': lightColor, 'lines|**': darkColor, 'scanner|**': lightColor };
    }

    const contextMenuItems = new WeakMap<View, Item>();

    function findCurrentItem(item: Item) {
        const items = item.folder && folderViewStyle === 'horizontal' ? folderItems : documents;
        return items?.slice().find((current) => (item.folder ? current.folder === item.folder : current.doc === item.doc)) ?? item;
    }

    async function handleContextMenuAction(view: View, item: Item, optionId: string) {
        if (optionId === 'open') {
            return onItemTap(item);
        }
        if (optionId === 'select') {
            return onItemLongPress(item);
        }
        if (!item.selected) {
            unselectAll();
            setSelected(findCurrentItem(item), true);
        }
        return handleSelectionAction({ object: view }, { id: optionId, name: optionId });
    }

    function getContextMenuItems(view: View) {
        const item = contextMenuItems.get(view);
        if (!item?.doc && !item?.folder) {
            return [];
        }
        const options = getSelectionToolbarOptions(nbSelected === 0 || (nbSelected === 1 && item.selected)).filter((option) => option.id !== 'select_all');
        return [
            ...(isTrash ? [] : [{ id: 'open', title: lc('open'), icon: appIcon('open') }]),
            { id: 'select', title: lc('select'), icon: appIcon('select') },
            { separator: true },
            ...optionsToMenuItems(options)
        ];
    }

    // right click on Mac Catalyst, long press keeps selecting on the other platforms
    function onCollectionViewItemLoading(event: { view: View; bindingContext: Item }) {
        if (!isCatalyst || !event.bindingContext) {
            return;
        }
        const view = event.view instanceof ProxyViewContainer ? event.view.getChildAt(0) : event.view;
        if (!view) {
            return;
        }
        if (!contextMenuItems.has(view)) {
            setContextMenu(view, {
                items: () => getContextMenuItems(view),
                onSelect: (menuItem) => handleContextMenuAction(view, contextMenuItems.get(view), menuItem.id as string)
            });
        }
        contextMenuItems.set(view, event.bindingContext);
    }

    function getSelectionToolbarOptions(withRename = nbSelected === 1) {
        if (isTrash) {
            return [
                { id: 'select_all', name: lc('select_all'), icon: 'mdi-select-all' },
                { icon: 'mdi-restore', id: 'restore', name: lc('restore') },
                { color: colorError, icon: 'mdi-delete-forever', id: 'delete_permanently', name: lc('delete_permanently') }
            ];
        }
        // Main actions that appear in the toolbar (configurable, default 4)
        return [
            // one export menu gives all the PDF and images actions, like in the document view
            ...(CARD_APP
                ? [
                      { icon: 'mdi-file-pdf-box', id: 'pdf', name: lc('export_pdf') },
                      { icon: 'mdi-share-variant', id: 'share', name: lc('share_images') }
                  ]
                : [{ icon: 'mdi-export', id: 'export', name: lc('export') }]),
            { id: 'select_all', name: lc('select_all'), icon: 'mdi-select-all' },
            { icon: 'mdi-text-recognition', id: 'ocr', name: lc('ocr_document') },
            { color: colorError, icon: 'mdi-delete', id: 'delete', name: lc('delete') },
            ...(withRename ? [{ icon: 'mdi-rename', id: 'rename', name: lc('rename') }] : []),
            { icon: 'mdi-star', id: 'favorite', name: lc('toggle_favorite') },
            { icon: 'mdi-folder-swap', id: 'move_folder', name: lc('move_folder') },
            { icon: 'mdi-fullscreen', id: 'fullscreen', name: lc('show_fullscreen_images') },
            { icon: 'mdi-auto-fix', id: 'transform', name: lc('transform_images') },
            { icon: 'mdi-image-size-select-small', id: 'recompress_images', name: lc('recompress_images') },
            { icon: 'mdi-image-remove', id: 'delete_originals', name: lc('delete_original_images') }
        ];
    }

    async function handleSelectionAction(event, option: OptionType) {
        try {
            let result;
            DEV_LOG && console.log('handleSelectionAction', option.id);
            // these unselect everything once they succeed
            const unselectingActions: { [id: string]: () => Promise<unknown> } = {
                share: async () => showImagePopoverMenu((await getSelectedPagesAndPossibleSingleDocument())[0], event.object, { vertPos: VerticalPosition.ABOVE }),
                ocr: async () => detectOCR({ documents: await getSelectedDocuments() }),
                transform: async () => transformPages({ documents: await getSelectedDocuments() }),
                recompress_images: async () => recompressImages({ documents: await getSelectedDocuments() }),
                delete_originals: async () => deleteOriginalImages({ documents: await getSelectedDocuments() }),
                delete: deleteSelectedDocuments,
                restore: restoreSelectedDocuments,
                delete_permanently: deleteSelectedDocumentsPermanently
            };
            if (unselectingActions[option.id]) {
                if (await unselectingActions[option.id]()) {
                    unselectAll();
                }
                return;
            }
            switch (option.id) {
                case 'pdf':
                    const data = await getSelectedPagesAndPossibleSingleDocument();
                    await showPDFPopoverMenu({ pages: data[0], document: data[1], documents: data[2], anchor: event.object, popoverOptions: { vertPos: VerticalPosition.ABOVE } });
                    break;
                case 'select_all':
                    if (nbSelected === getTotalNbDocumentsWithFolders()) {
                        unselectAll();
                    } else {
                        selectAll();
                    }
                    break;
                case 'rename':
                    const item = [...folderItems.slice(), ...documents.slice(getDocumentsStartIndex())].find((current) => current.selected);
                    result = await promptForText({
                        title: lc('rename'),
                        defaultText: (item.doc || item.folder).name,
                        hintText: lc('name')
                    });
                    if (result.result && result.text?.length) {
                        await (item.doc || item.folder).save({
                            name: result.text
                        });
                    }
                    break;
                case 'fullscreen':
                    await fullscreenSelectedDocuments();
                    unselectAll();
                    break;
                case 'favorite':
                    await toggleFavoriteSelectedDocuments();
                    break;
                case 'move_folder':
                    const selected = await getSelectedDocuments();
                    const MoveToFolderSheet = (await import('~/components/common/MoveToFolderSheet.svelte')).default;
                    const folderName = await showBottomSheet({
                        parent: this,
                        view: MoveToFolderSheet,
                        windowSoftInputMode: SHEET_PAN_SOFT_INPUT_MODE,
                        ignoreTopSafeArea: true,
                        props: {
                            folders: (await documentsService.folderRepository.findAllFolders()).filter((f) => f.name !== 'none'),
                            currentFolder: folder
                        }
                    });
                    if (typeof folderName === 'string') {
                        for (let index = 0; index < selected.length; index++) {
                            await selected[index].setFolder({ folderName: folderName || undefined });
                        }
                        unselectAll();
                    }
                    break;
            }
        } catch (error) {
            showError(error);
        }
    }

    const createFolder = tryCatchFunction(async () => {
        const result = await promptForText({ title: lc('new_folder'), hintText: lc('name') });
        const name = result.result ? buildFolderName(folder?.name, result.text ?? '') : null;
        if (!name) {
            return;
        }
        // a new folder is empty: it would not show without the setting
        if (!ApplicationSettings.getBoolean(SETTINGS_SHOW_EMPTY_FOLDERS, DEFAULT_SHOW_EMPTY_FOLDERS)) {
            ApplicationSettings.setBoolean(SETTINGS_SHOW_EMPTY_FOLDERS, true);
            showSnack({ message: lc('empty_folders_shown') });
        }
        await documentsService.createFolder(name);
    });

    async function setFolderColor() {
        try {
            const color = await pickColor(folder.color || colorPrimary, { anchor: page?.nativeView });
            if (color) {
                await folder.save({ color: color.hex });
                folder = folder; //for svelte to pick up change
            }
        } catch (error) {
            showError(error);
        }
    }
    function itemTemplateSpanSize(item?: Item) {
        // the item can be gone already: a layout pass still asks for positions of the previous data
        if (item?.type === 'folders' || item?.type === 'folder') {
            return $nbColumns;
        }
        return 1;
    }
    const openSyncSettings = tryCatchFunction(async () =>
        showSettings({
            subSettingsOptions: 'sync'
        })
    );

    const openPreferences = tryCatchFunction(async () => {
        const Settings = (await import('~/components/settings/Settings.svelte')).default;
        navigate({ page: Settings });
    });
    const openTrash = tryCatchFunction(async () => {
        const TrashList = (await import('~/components/list/TrashList.svelte')).default;
        navigate({ page: TrashList });
    });
    $: primaryAction = actions.find((action) => action.primary);
    $: secondaryActions = actions.filter((action) => !action.primary);
    $: plusMenu = secondaryActions.map((action) => ({ title: action.text, icon: appIcon(action.icon), onSelect: action.onTap }));
    // the main actions of the selection, in order: the rest goes to the more menu
    function getSelectionActionIds() {
        if (isTrash) {
            return ['select_all', 'restore', 'delete_permanently'];
        }
        return CARD_APP ? (__IOS__ ? ['share', 'favorite', 'move_folder', 'delete'] : ['favorite', 'move_folder', 'delete']) : __IOS__ ? ['export', 'ocr', 'delete'] : ['export', 'delete'];
    }
    function splitSelectionOptions(options: OptionType[]) {
        const toolbarIds = getSelectionActionIds();
        return {
            main: toolbarIds.map((id) => options.find((option) => option.id === id)).filter(Boolean),
            more: options.filter((option) => !toolbarIds.includes(option.id))
        };
    }
    const onSelectionAction = (option: OptionType) => handleSelectionAction({ object: collectionView?.nativeView }, option);
    // computed when the menu opens: a selected folder expands to its documents
    async function getSelectionExportMenu() {
        const [pages, document, documents] = await getSelectedPagesAndPossibleSingleDocument();
        return getExportMenu({ pages, document, documents });
    }
    const getSelectionActionProps = (option: OptionType) => (option.id === 'export' ? { menu: getSelectionExportMenu } : { onTap: () => onSelectionAction(option) });
    // Android: the actions are in the top bar while selecting, iOS: in the bottom toolbar
    $: selectionOptions = nbSelected > 0 ? splitSelectionOptions(getSelectionToolbarOptions()) : { main: [], more: [] };
    $: selectionMoreMenu = optionsToMenuItems(selectionOptions.more, onSelectionAction);
    function getSelectionBottomItems({ main, more }: { main: OptionType[]; more: OptionType[] }) {
        if (__ANDROID__) {
            return [];
        }
        const toolbarItem = (option: OptionType): any[] => [{ spacer: true }, { text: option.name, icon: appIcon(option.id), color: option.color, ...getSelectionActionProps(option) }];
        // like the document view: export, ocr, more, delete
        const moreItems = more.length ? [{ spacer: true }, { text: lc('more_options'), icon: appIcon('more'), menu: optionsToMenuItems(more, onSelectionAction) }] : [];
        return [...main.filter((option) => option.id !== 'delete').flatMap(toolbarItem), ...moreItems, ...main.filter((option) => option.id === 'delete').flatMap(toolbarItem), { spacer: true }];
    }
    $: bottomItems = selecting
        ? getSelectionBottomItems(selectionOptions)
        : __IOS__ && !isTrash && !onlyForImport
          ? [
                { search: true },
                ...(plusMenu.length > 1
                    ? [{ text: lc('add'), icon: appIcon('add'), menu: plusMenu }]
                    : plusMenu.length === 1
                      ? [{ text: lc('add'), icon: appIcon('add'), onTap: secondaryActions[0].onTap }]
                      : []),
                ...(primaryAction ? [{ text: primaryAction.text, icon: appIcon(primaryAction.icon), prominent: true, color: folderAccent?.accent ?? colorPrimary, onTap: primaryAction.onTap }] : [])
            ]
          : [];
    $: trashMenuItems = !isTrash && trashEnabled ? [{ title: lc('open_trash'), icon: appIcon('trash'), onSelect: openTrash }] : [];
    const newFolderMenuItem: MenuItem = { title: lc('new_folder'), icon: appIcon('new_folder'), onSelect: createFolder };
    let iosMenu: MenuItem[];
    $: iosMenu = [{ title: lc('view_style'), icon: appIcon('view_style'), items: getIOSViewStyleItems(viewStyle, folderViewStyle, sortOrder) }, newFolderMenuItem, ...trashMenuItems];
    let optionsMenu: MenuItem[];
    $: optionsMenu = [newFolderMenuItem, ...trashMenuItems, { title: lc('preferences'), icon: appIcon('settings'), onSelect: openPreferences }];

    function onSearchChange(event: { text: string }) {
        const query = event.text?.toLowerCase();
        showSearch = !!query;
        clearTimeout(searchTimer);
        searchTimer = setTimeout(() => refresh(false, query?.length > 1 ? query : undefined), 500);
    }
    function onSearchCancel() {
        clearTimeout(searchTimer);
        showSearch = false;
        refresh(false, undefined);
    }
    const iosRight = { 'ios.position': 'right' };
    // the items at the right of the bar, in order: `onTap` is the tap listener, `key` is only for the {#each}
    let appBarItems: { key: string; icon?: string; text?: string; menu?: MenuItem[] | (() => Promise<MenuItem[]>); prominent?: boolean; busy?: boolean; onTap?: (event) => void; 'ios.position'?: string }[] = [];
    $: if (selecting) {
        appBarItems = __IOS__
            ? [{ key: 'cancel', ...iosRight, prominent: true, text: lc('cancel'), onTap: unselectAll }]
            : [
                  ...selectionOptions.main.map((option) => ({
                      key: option.id,
                      icon: appIcon(option.id),
                      text: option.name,
                      ...getSelectionActionProps(option)
                  })),
                  ...(selectionMoreMenu.length ? [{ key: 'selection_more', icon: appIcon('more'), menu: selectionMoreMenu }] : [])
              ];
    } else if (isTrash) {
        appBarItems = [{ key: 'empty_trash', icon: appIcon('empty_trash'), ...iosRight, text: lc('empty_trash'), onTap: emptyTrash }];
    } else if (onlyForImport) {
        appBarItems = [];
    } else if (folder) {
        appBarItems = [
            { key: 'new_folder', icon: appIcon('new_folder'), ...iosRight, text: lc('new_folder'), onTap: createFolder },
            { key: 'color', icon: appIcon('color'), ...iosRight, text: lc('color'), onTap: setFolderColor }
        ];
    } else if (__IOS__) {
        // a spinner in the bar replaces the sync button while it runs: UIKit has no indeterminate progress bar
        appBarItems = [
            ...(syncEnabled ? [{ key: 'sync', icon: appIcon('sync'), ...iosRight, text: lc('sync'), busy: syncRunning, onTap: syncRunning ? undefined : syncDocuments }] : []),
            { key: 'preferences', icon: appIcon('settings'), ...iosRight, text: lc('preferences'), onTap: openPreferences },
            { key: 'more', icon: appIcon('more'), ...iosRight, menu: iosMenu }
        ];
    } else {
        appBarItems = [
            ...(syncEnabled ? [{ key: 'sync', icon: appIcon('sync'), ...iosRight, text: lc('sync'), onTap: syncDocuments }] : []),
            { key: 'view_style', icon: appIcon('view_style'), ...iosRight, menu: viewOptionsMenu, text: lc('view_style') },
            { key: 'more', icon: appIcon('more'), ...iosRight, menu: optionsMenu }
        ];
    }
    let canGoBack = false;
    onMount(() => {
        canGoBack = !!folder || isTrash || !!Frame.topmost()?.canGoBack();
    });

    const emptyTrash = tryCatchFunction(async () => {
        const confirmed = await confirm({
            cancelButtonText: lc('cancel'),
            message: lc('confirm_empty_trash'),
            okButtonText: lc('delete_permanently'),
            title: lc('delete_permanently')
        });
        if (confirmed && isTrash) {
            await documentsService.deleteDocuments(await getAllDocuments());
            return true;
        }
    });
</script>

<appPage bind:this={page} id="documentList" android:statusBarStyle={selectionBar.statusBarStyle} on:navigatedFrom={onNavigatedFrom} on:navigatedTo={onNavigatedTo}>
    <appBar
        bind:this={appBar}
        android:backgroundColor={selectionBar.backgroundColor ?? folderAccent?.container}
        ios:backgroundColor={selecting ? undefined : folderAccent?.accent}
        class="listAppBar"
        {bottomItems}
        color={selectionBar.color}
        formattedTitle={selecting || __IOS__ ? null : folderTitle}
        iosIconRenderingMode="alwaysTemplate"
        scrollBehavior="lift"
        scrollTargetId="documentsCollectionView"
        searchHint={lc('search')}
        searchMode={folder && __ANDROID__ ? 'collapsible' : 'inline'}
        searchPlacement="integrated"
        searchable={!isTrash && !onlyForImport && nbSelected === 0}
        size={folder && __IOS__ && !$isLandscape ? 'large' : 'small'}
        subtitle={folder && nbSelected === 0 ? lcp('documents_count', folder.count) : null}
        title={selecting ? lp('selected', nbSelected) : (__IOS__ && !folder) || isTrash ? title : folder?.name}
        titleAlignment="leading"
        ios:translucent={true}
        on:searchChange={onSearchChange}
        on:searchCancel={onSearchCancel}>
        {#if __ANDROID__}
            <appBarSearchField><textfield backgroundColor="transparent" floating={false} fontSize={16} hint={lc('search')} returnKeyType="search" variant="none" /></appBarSearchField>
        {/if}
        {#if (__ANDROID__ && selecting) || modal || (__ANDROID__ && canGoBack)}
            <navigationButton {...{ 'android.systemIcon': selecting ? 'ic_menu_close_clear_cancel' : 'ic_menu_back' }} on:tap={selecting ? unselectAll : actionBarOnGoBack} />
        {/if}
        <!-- the items are added in the order they are made: all of them are made again when the selection starts or the sync state changes, or the new ones come in reverse order -->
        {#key `${selecting}${syncRunning}`}
            {#each appBarItems as { key, onTap, busy, ...props } (key)}
                {#if busy}
                    <appBarItem {...props}><activityindicator busy={true} height={24} width={24} /></appBarItem>
                {:else if onTap}
                    <appBarItem {...props} on:tap={onTap} />
                {:else}
                    <appBarItem {...props} />
                {/if}
            {/each}
        {/key}
    </appBar>
    <gridlayout class="pageContent" rows="auto,auto,*">
        <slot name="abovecollectionview" />
        <collectionView
            bind:this={collectionView}
            id="documentsCollectionView"
            {colWidth}
            itemTemplateSelector={(item) => itemTemplateSelector(viewStyle, item)}
            items={documents}
            paddingBottom={__IOS__ ? 16 : Math.max($windowInset.bottom, BOTTOM_BUTTON_OFFSET)}
            paddingLeft={contentPadding}
            paddingRight={contentPadding}
            row={2}
            spanSize={itemTemplateSpanSize}
            on:itemLoading={onCollectionViewItemLoading}
            ios:animateItemUpdate={false}
            ios:autoReloadItemOnLayout={true}
            android:marginTop={selectionBarGap}
            {...collectionViewOptions}>
            <Template key="folder" let:item>
                <FolderCell
                    name={folder ? item.folder.name.replace(folder.name + '/', '') : item.folder.name}
                    {item}
                    marginLeft={folderMargin}
                    marginRight={folderMargin}
                    {selectionMode}
                    tile={false}
                    on:longPress={() => onItemLongPress(item)}
                    on:tap={() => onItemTap(item)} />
            </Template>
            <Template key="folders" let:item>
                <collectionView
                    bind:this={foldersCollectionView}
                    colWidth={140}
                    height={62}
                    items={folderItems}
                    orientation="horizontal"
                    paddingLeft={Math.max(0, folderMargin - 4)}
                    row={1}
                    visibility={folders?.length ? 'visible' : 'collapsed'}
                    on:itemLoading={onCollectionViewItemLoading}>
                    <Template let:item>
                        <FolderCell
                            name={folder ? item.folder.name.replace(folder.name + '/', '') : item.folder.name}
                            {item}
                            margin={4}
                            {selectionMode}
                            on:longPress={() => onItemLongPress(item)}
                            on:tap={() => onItemTap(item)} />
                    </Template>
                </collectionView>
            </Template>
            <slot />
        </collectionView>
        <progress backgroundColor="transparent" busy={true} indeterminate={true} row={2} verticalAlignment="top" visibility={__ANDROID__ && (loading || syncRunning) ? 'visible' : 'collapse'} />
        {#if showNoDocument && !isTrash && !searching}
            <CardsEmpty
                actionText={CARD_APP ? lc('scan_card') : lc('scan_document')}
                help={CARD_APP ? lc('no_card_yet_help') : lc('no_document_yet_help')}
                marginBottom="15%"
                onScan={() => actions.find((action) => action.primary)?.onTap()}
                row={2}
                title={CARD_APP ? lc('no_card_yet_title') : lc('no_document_yet_title')}
                verticalAlignment="center" />
        {:else if showNoDocument}
            <flexlayout
                flexDirection="column"
                horizontalAlignment="center"
                marginBottom={isTrash ? 0 : '30%'}
                paddingLeft={16}
                paddingRight={16}
                row={2}
                verticalAlignment="center"
                width="80%"
                transition:fade={{ duration: 200 }}>
                <lottie
                    async={true}
                    autoPlay={PRODUCTION}
                    flexShrink={2}
                    keyPathColors={lottieColors}
                    loop={true}
                    src="~/assets/lottie/scanning.lottie"
                    visibility={isTrash ? 'collapsed' : 'visible'} />
                <label
                    color={colorOnSurfaceVariant}
                    flexShrink={0}
                    fontSize={19}
                    text={searching ? lc('no_document_found') : isTrash ? lc('no_trashed_document') : lc('no_document_yet')}
                    textAlignment="center"
                    textWrap={true} />
            </flexlayout>
        {/if}
        {#if !onlyForImport && editingTitle}
            <EditNameActionBar {folder} onRenameSuccessful={() => (folder = folder)} bind:editingTitle />
        {/if}
    </gridlayout>
    <appPageOverlay>
        {#if showActionButton && !__IOS__}
            <slot name="fab" />
        {/if}
    </appPageOverlay>
</appPage>
