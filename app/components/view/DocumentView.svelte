<script context="module" lang="ts">
    import { Template } from '@nativescript-community/svelte-native/components';
    import { NativeViewElementNode } from '@nativescript-community/svelte-native/dom';
    import { confirm } from '@nativescript-community/ui-dialogs';
    import { CollectionView, type CollectionViewReorderEventData } from '@nativescript-community/ui-collectionview';
    import { Img } from '@nativescript-community/ui-image';
    import { showBottomSheet } from '@nativescript-community/ui-bottomsheet/svelte';
    import { type MenuItem, showMenu } from '@nativescript-community/ui-menu';
    import { AnimationDefinition, Application, ApplicationSettings, EventData, Page, StackLayout, View } from '@nativescript/core';
    import { AndroidActivityBackPressedEventData } from '@nativescript/core/application';
    import { showError } from '@shared/utils/showError';
    import { goBack, navigate, showModal } from '@shared/utils/svelte/ui';
    import { prefs } from '@shared/services/preferences';
    import dayjs from 'dayjs';
    import { onDestroy, onMount } from 'svelte';
    import { type Writable, writable } from 'svelte/store';
    import PdfEdit from '~/components/edit/DocumentEdit.svelte';
    import DocumentPageRow from '~/components/view/DocumentPageRow.svelte';
    import DocumentPageTile from '~/components/view/DocumentPageTile.svelte';
    import { lc, lcp } from '~/helpers/locale';
    import { onThemeChanged } from '~/helpers/theme';
    import { OCRDocument, OCRPage } from '~/models/OCRDocument';
    import {
        DocumentDeletedEventData,
        DocumentPageDeletedEventData,
        DocumentPageUpdatedEventData,
        DocumentPagesAddedEventData,
        DocumentUpdatedEventData,
        documentsService
    } from '~/services/documents';
    import { syncServicesStore } from '~/services/sync';
    import { SERVICES_SYNC_COLOR, SERVICES_SYNC_MASK } from '~/services/sync/types';
    import { SERVICES_SYNC_TITLES } from '~/services/sync/ui';
    import { appIcon } from '~/utils/appIcons';
    import { optionsToMenuItems } from '~/utils/appMenu';
    import { updateRowPositions as updateSharedRowPositions } from '@shared/utils/groupedRows';
    import type { RowPosition } from '~/utils/groupedRows';
    import {
        DEFAULT_DOCUMENT_VIEW_STYLE,
        DEFAULT_NB_COLUMNS_VIEW,
        DEFAULT_NB_COLUMNS_VIEW_LANDSCAPE,
        DOCUMENT_TILE_RATIO,
        SETTINGS_DOCUMENT_VIEW_STYLE,
        SETTINGS_NB_COLUMNS_VIEW,
        SETTINGS_NB_COLUMNS_VIEW_LANDSCAPE,
        SHEET_PAN_SOFT_INPUT_MODE
    } from '~/utils/constants';
    import { getSyncedServices, getTileRadius, isAutoName } from '~/utils/documentCell';
    import { getSelectedPages, subscribeDocumentEvents } from '~/utils/documentView';
    import { computeStorageSizes } from '~/utils/originals';
    import {
        deleteOriginalImages,
        detectOCR,
        formatStorageSizes,
        getExportMenu,
        hideLoading,
        importAndScanImage,
        importImageFromCamera,
        onBackButton,
        recompressImages,
        showLoading,
        showOCRData,
        transformPages,
        tryCatchFunction
    } from '~/utils/ui';
    import { getHorizontalInsets } from '~/utils/safeArea';
    import { getSelectionBarStyle } from '~/utils/selectionBar';
    import { colors, hasCamera, isLandscape, screenHeightDips, screenWidthDips, windowInset } from '~/variables';

    // 16 from the screen edge to a tile, 12 between two tiles
    const rowMargin = 6;
    const columnsPadding = 10;
    interface Item {
        page: OCRPage;
        selected: boolean;
        index: number;
        position?: RowPosition;
    }
</script>

<script lang="ts">
    /* eslint-disable svelte/infinite-reactive-loop -- reactive statements only build menus whose closures update nbSelected, never run in them */
    // technique for only specific properties to get updated on store change
    $: ({ colorBackground, colorError, colorOnPrimaryContainer, colorPrimary, colorPrimaryContainer } = $colors);
    $: selectionBar = getSelectionBarStyle(__ANDROID__ && nbSelected > 0, $colors);

    export let document: OCRDocument;
    export let transitionOnBack = true;
    let collectionView: NativeViewElementNode<CollectionView>;
    let fabHolder: NativeViewElementNode<StackLayout>;
    let page: NativeViewElementNode<Page>;
    let nbSelected = 0;
    // the stored style is shared by every document view: it survives closing and reopening
    let viewStyle: string = ApplicationSettings.getString(SETTINGS_DOCUMENT_VIEW_STYLE, DEFAULT_DOCUMENT_VIEW_STYLE);
    $: asList = viewStyle !== 'grid';
    $: expanded = viewStyle === 'list_expanded';
    // the page numbers are frozen while the mode runs: a moved page keeps its number, like the reorder sheet
    let reordering = false;
    let reorderNumbers: Map<string, number> = null;
    // read by the rows, which are not children of this component
    const selectionMode: Writable<boolean> = writable(false);
    $: selectionMode.set(nbSelected > 0);

    let nbColumns = updateColumns($isLandscape);

    function updateColumns(isLandscape) {
        return isLandscape
            ? ApplicationSettings.getNumber(SETTINGS_NB_COLUMNS_VIEW_LANDSCAPE, DEFAULT_NB_COLUMNS_VIEW_LANDSCAPE)
            : ApplicationSettings.getNumber(SETTINGS_NB_COLUMNS_VIEW, DEFAULT_NB_COLUMNS_VIEW);
    }
    $: nbColumns = updateColumns($isLandscape);
    $: colWidth = asList ? '100%' : 100 / nbColumns + '%';
    // the rows carry their own side margins, the tiles share the one of the collection
    $: contentPadding = asList ? 0 : columnsPadding;
    $: itemWidth = (($isLandscape ? screenHeightDips : screenWidthDips) - getHorizontalInsets($windowInset) - 2 * columnsPadding) / nbColumns - 2 * rowMargin;
    $: tileRadius = getTileRadius(itemWidth, itemWidth * DOCUMENT_TILE_RATIO);

    const onNbColumnsPreferenceChanged = () => (nbColumns = updateColumns($isLandscape));
    prefs.on(`key:${SETTINGS_NB_COLUMNS_VIEW}`, onNbColumnsPreferenceChanged);
    prefs.on(`key:${SETTINGS_NB_COLUMNS_VIEW_LANDSCAPE}`, onNbColumnsPreferenceChanged);

    const pages = document.getObservablePages();
    let items = pages.map<Item>((page, index) => ({ selected: false, page, index }));

    // the rows of the pages form one group: only the first and last get the outer corners.
    // `from` and `to` limit the check to the rows around a change, the others are left alone
    function updateRowPositions(from = 0, to = items.length - 1) {
        // undefined (past the end) must not be a group: it is what marks the last row
        const changed = updateSharedRowPositions(
            (index) => items.getItem(index),
            items.length,
            (item) => (item ? 'page' : undefined),
            from,
            to
        );
        changed.forEach((index) => items.setItem(index, items.getItem(index)));
    }
    updateRowPositions();

    function itemTemplateSelector() {
        return asList ? 'list' : 'grid';
    }
    function selectViewStyle(id: string) {
        const changed = id !== viewStyle;
        viewStyle = id;
        ApplicationSettings.setString(SETTINGS_DOCUMENT_VIEW_STYLE, viewStyle);
        if (changed) {
            // the selector is a stable function: the cells are bound again by hand
            collectionView?.nativeView?.refresh();
        }
    }
    // the style is passed in: a reactive statement only tracks what it reads itself
    function getViewStyleItems(currentStyle: string): MenuItem[] {
        return [
            { title: lc('grid'), checked: currentStyle === 'grid', onSelect: () => selectViewStyle('grid') },
            { title: lc('list'), checked: currentStyle === 'list', onSelect: () => selectViewStyle('list') },
            { title: lc('expanded'), checked: currentStyle === 'list_expanded', onSelect: () => selectViewStyle('list_expanded') }
        ];
    }
    $: viewStyleMenu = [{ separator: true, title: lc('view_style') }, ...getViewStyleItems(viewStyle)];

    $: favorite = document.favorite === 1;
    $: hasOriginals = document.pages.some((current) => current.sourceImagePath);
    $: services = getSyncedServices(document._synced, $syncServicesStore, SERVICES_SYNC_MASK, SERVICES_SYNC_COLOR);
    // an auto named document is titled by its date and time, a named one has its date in the subtitle
    $: autoName = isAutoName(document.name, document.createdDate);
    $: title = autoName ? dayjs(document.createdDate).format('lll') : document.name;
    $: subtitle = [...(autoName ? [] : [dayjs(document.createdDate).format('ll')]), lcp('nb_pages', document.pages.length), formatStorageSizes(computeStorageSizes(document.pages))].join(' · ');

    function getSyncedServiceTitle(type: string) {
        return SERVICES_SYNC_TITLES[type] + ' · ' + type.split('_')[1].toUpperCase();
    }

    // the export of the selected pages, or of the whole document
    function getDocumentExportMenu(selected: number, current: OCRDocument): MenuItem[] {
        const exported = selected > 0 ? getSelectedPages(items, current) : current.pages.map((currentPage) => ({ page: currentPage, document: current }));
        return getExportMenu({ document: current, documents: [current], pages: exported });
    }
    function getDocumentMenu(withOriginals: boolean, currentStyle: string): MenuItem[] {
        return [
            // Android has the view style action in its bar; iOS only has the more menu
            ...(__IOS__ ? [{ title: lc('view_style'), icon: appIcon('view_style'), items: getViewStyleItems(currentStyle) }] : []),
            ...optionsToMenuItems(
                [
                    { id: 'rename', name: lc('rename') },
                    { id: 'select', name: lc('select_pages') },
                    { id: 'reorder', name: lc('reorder_pages') },
                    { id: 'move_folder', name: lc('move_folder') },
                    { id: 'ocr', name: lc('ocr_document') },
                    { id: 'show_ocr', name: lc('show_ocr_text') },
                    { id: 'transform', name: lc('transform_images') },
                    { id: 'recompress_images', name: lc('recompress_images') },
                    ...(withOriginals ? [{ id: 'delete_originals', name: lc('delete_original_images') }] : []),
                    { id: 'delete', name: lc('delete') }
                ],
                (option) => runDocumentOption(option.id)
            )
        ];
    }
    function getSelectionMenu(withOriginals: boolean): MenuItem[] {
        return optionsToMenuItems(
            [
                { id: 'select_all', name: lc('select_all') },
                { id: 'show_ocr', name: lc('show_ocr_text') },
                { id: 'transform', name: lc('transform_images') },
                { id: 'recompress_images', name: lc('recompress_images') },
                ...(withOriginals ? [{ id: 'delete_originals', name: lc('delete_original_images') }] : [])
            ],
            (option) => runSelectionOption(option.id)
        );
    }
    // the pages come from the camera, a file, the gallery or another document
    function getAddMenu(camera: boolean): MenuItem[] {
        return [
            ...(camera ? [{ id: 'camera', title: lc('add_from_camera'), icon: appIcon('camera') }] : []),
            { id: 'files', title: lc('import_from_file'), icon: appIcon('import_file') },
            { id: 'import_image', title: lc('import_from_image'), icon: appIcon('import_image') },
            { id: 'import_document', title: lc('import_from_other_document'), icon: appIcon('batch') }
        ].map((item) => ({ ...item, onSelect: () => runAddOption(item.id) }));
    }
    // iOS: the bottom toolbar, the main action at its trailing end. Android has the FABs, and the bar of the selection
    function getBottomItems(selected: number, withOriginals: boolean, exportItems: MenuItem[], reorderingPages: boolean) {
        if (!__IOS__ || reorderingPages) {
            return [];
        }
        if (selected > 0) {
            return [
                { spacer: true },
                { text: lc('share'), icon: appIcon('share'), menu: exportItems },
                { spacer: true },
                { text: lc('ocr_document'), icon: appIcon('ocr'), onTap: () => runSelectionOption('ocr') },
                { spacer: true },
                { text: lc('more_options'), icon: appIcon('more'), menu: getSelectionMenu(withOriginals) },
                { spacer: true },
                { text: lc('delete'), icon: appIcon('delete'), color: colorError, onTap: () => runSelectionOption('delete') },
                { spacer: true }
            ];
        }
        return [
            { text: lc('export'), icon: appIcon('export'), menu: exportItems },
            { spacer: true },
            { text: lc('add'), icon: appIcon('add'), menu: getAddMenu(false) },
            { text: lc('add_from_camera'), icon: appIcon('camera'), prominent: true, color: colorPrimary, onTap: () => addPages() }
        ];
    }
    $: documentMenu = getDocumentMenu(hasOriginals, viewStyle);
    $: selectionMenu = getSelectionMenu(hasOriginals);
    $: addMenu = getAddMenu($hasCamera);
    $: exportMenu = getDocumentExportMenu(nbSelected, document);
    $: bottomItems = getBottomItems(nbSelected, hasOriginals, exportMenu, reordering);

    function showExportMenu(event: EventData) {
        showMenu({ anchor: event.object instanceof View ? event.object : null, items: exportMenu });
    }
    async function showMenuAbove(event: EventData, items: MenuItem[]) {
        try {
            if (event.object instanceof View) {
                await showMenu({ anchor: event.object, placement: { horizontal: 'end', vertical: 'above' }, items });
            }
        } catch (error) {
            showError(error);
        }
    }

    async function addPages(inverseUseSystemCamera = false) {
        try {
            await importImageFromCamera({ document, inverseUseSystemCamera });
        } catch (error) {
            showError(error);
        }
    }

    async function toggleFavorite() {
        try {
            await document.save({ favorite: favorite ? 0 : 1 }, false, true);
        } catch (error) {
            showError(error);
        }
    }
    async function deleteDoc() {
        try {
            const result = await confirm({
                title: lc('delete'),
                message: lc('confirm_delete'),
                okButtonText: lc('delete'),
                cancelButtonText: lc('cancel')
            });
            if (result) {
                try {
                    await documentsService.deleteDocuments([document]);
                    goBack({
                        // null is important to say no transition! (override enter transition)
                        transition: null
                    });
                } catch (err) {
                    console.error(err, err.stack);
                }
            }
        } catch (err) {
            showError(err);
        }
    }

    function setSelected(item: Item, selected: boolean) {
        if (item.selected !== selected) {
            items.some((d, index) => {
                if (d === item) {
                    nbSelected += selected ? 1 : -1;
                    d.selected = selected;
                    items.setItem(index, d);
                    return true;
                }
            });
        }
    }
    function unselectAll() {
        if (items) {
            nbSelected = 0;
            items.splice(0, items.length, ...items.map((i) => ({ ...i, selected: false })));
        }
    }
    function selectAll() {
        if (items) {
            items.splice(0, items.length, ...items.map((i) => ({ ...i, selected: true })));
            nbSelected = items.length;
        }
    }
    function toggleSelection(item: Item) {
        setSelected(item, !item.selected);
    }
    async function onItemTap(item: Item) {
        try {
            if (reordering) {
                return;
            }
            if (nbSelected > 0) {
                toggleSelection(item);
            } else {
                const index = items.findIndex((p) => p.page === item.page);
                navigate({
                    page: PdfEdit,
                    props: {
                        document,
                        startPageIndex: index
                    }
                });
            }
        } catch (error) {
            showError(error);
        }
    }
    function onGoBack() {
        goBack(
            transitionOnBack
                ? undefined
                : {
                      transition: null
                  }
        );
    }

    const onAndroidBackButton = (data: AndroidActivityBackPressedEventData) =>
        onBackButton(page?.nativeView, () => {
            data.cancel = true;
            if (reordering) {
                cancelReorder();
            } else if (nbSelected > 0) {
                unselectAll();
            } else {
                onGoBack();
            }
        });
    async function deleteSelectedPages() {
        if (nbSelected > 0) {
            try {
                const result = await confirm({
                    title: lc('delete'),
                    message: lcp('confirm_delete_pages', nbSelected),
                    okButtonText: lc('delete'),
                    cancelButtonText: lc('cancel')
                });
                if (result) {
                    const indexes = [];
                    items.forEach((d, index) => {
                        if (d.selected) {
                            indexes.push(index);
                        }
                    });
                    for (let index = indexes.length - 1; index >= 0; index--) {
                        await document.deletePage(indexes[index]);
                    }
                    nbSelected = 0;
                    return true;
                }
            } catch (error) {
                showError(error);
            }
        }
    }
    function getImageView(index: number) {
        return collectionView?.nativeView?.getViewForItemAtIndex(index)?.getViewById<Img>('imageView');
    }

    function onPagesAdded(event: DocumentPagesAddedEventData) {
        if (event.doc.id !== document.id) {
            return;
        }
        document = event.doc;
        try {
            if (items) {
                const length = items.length;
                items.push(...event.pages.map((page, index) => ({ page, selected: false, index: length + index })));
                // only the old last row and the new ones get a place in the group
                updateRowPositions(length - 1);
            }
        } catch (error) {
            showError(error, { silent: true });
        }
    }
    function onDocumentPageUpdated(event: DocumentPageUpdatedEventData) {
        if (event.doc.id !== document.id) {
            return;
        }
        document = event.doc;
        const index = event.pageIndex;
        const current = items.getItem(index);
        if (current) {
            const page = document.getObservablePages().getItem(index);
            if (!!event.imageUpdated) {
                const imageView = getImageView(index);
                if (imageView) {
                    imageView?.updateImageUri();
                } else if (__IOS__) {
                    collectionView?.nativeElement?.refreshVisibleItems();
                }
            }
            items.setItem(index, { ...current, page });
        }
    }
    function onDocumentPageDeleted(event: DocumentPageDeletedEventData) {
        if (event.doc.id !== document.id) {
            return;
        }
        document = event.doc;
        const index = event.pageIndex;
        items.splice(index, 1);
        for (let i = index; i < items.length; i++) {
            const item = items.getItem(i);
            item.index -= 1;
            items.setItem(i, item);
        }
        // only the rows next to the removed one can change place
        updateRowPositions(index - 1, index + 1);
    }
    function onDocumentUpdated(event: DocumentUpdatedEventData) {
        if (document.id === event.doc.id) {
            document = event.doc;
        }
    }
    function onDocumentsDeleted(event: DocumentDeletedEventData) {
        if (event.documents.findIndex((d) => d.id === document.id) !== -1) {
            goBack({
                // null is important to say no transition! (override enter transition)
                transition: null
            });
        }
    }

    function onSnackMessageAnimation({ animationArgs }: EventData & { animationArgs: AnimationDefinition[] }) {
        if (fabHolder) {
            const snackAnimation = animationArgs[0];
            animationArgs.push({
                target: fabHolder.nativeView,
                translate: { x: 0, y: snackAnimation.translate.y === 0 ? -70 : 0 },
                duration: snackAnimation.duration
            });
        }
    }

    onMount(() => {
        Application.on('snackMessageAnimation', onSnackMessageAnimation);
        if (__ANDROID__) {
            Application.android.on(Application.android.activityBackPressedEvent, onAndroidBackButton);
        }
        documentsService.documentRepository.incrementUsage(document).catch(() => {});
        return subscribeDocumentEvents({
            updated: onDocumentUpdated,
            deleted: onDocumentsDeleted,
            pageDeleted: onDocumentPageDeleted,
            pageUpdated: onDocumentPageUpdated,
            pagesAdded: onPagesAdded
        });
    });
    onDestroy(() => {
        items = null;
        prefs.off(`key:${SETTINGS_NB_COLUMNS_VIEW}`, onNbColumnsPreferenceChanged);
        prefs.off(`key:${SETTINGS_NB_COLUMNS_VIEW_LANDSCAPE}`, onNbColumnsPreferenceChanged);
        Application.off('snackMessageAnimation', onSnackMessageAnimation);
        if (__ANDROID__) {
            Application.android.off(Application.android.activityBackPressedEvent, onAndroidBackButton);
        }
    });

    function refreshCollectionView() {
        collectionView?.nativeView?.refresh();
    }
    onThemeChanged(refreshCollectionView);

    async function reorderPages() {
        try {
            const ReorderPagesSheet = (await import('~/components/view/ReorderPagesSheet.svelte')).default;
            const order: string[] = await showBottomSheet({
                parent: page,
                view: ReorderPagesSheet,
                ignoreTopSafeArea: true,
                props: { pages: document.pages }
            });
            if (order) {
                await document.save({ pagesOrder: order }, true);
                rebuildItems();
            }
        } catch (error) {
            showError(error);
        }
    }

    // the list reorders in place: the rows show handles, the order is saved on exit or dropped on cancel
    function startReordering() {
        if (nbSelected > 0) {
            unselectAll();
        }
        reorderNumbers = new Map(items.map((item, index) => [item.page.id, index + 1]));
        reordering = true;
        // the rows read the mode when they are bound again
        refreshCollectionView();
    }
    async function exitReordering(saveOrder: boolean) {
        try {
            const pagesOrder = [...items.map((item) => item.page.id)];
            // the bar leaves the mode first: the save can not be raced by a cancel
            reordering = false;
            reorderNumbers = null;
            if (saveOrder) {
                await document.save({ pagesOrder }, true);
            }
            // the document still has the order it had when the mode started on cancel, the saved one otherwise
            rebuildItems();
        } catch (error) {
            showError(error);
        }
    }
    function cancelReorder() {
        exitReordering(false);
    }
    function saveReorder() {
        exitReordering(true);
    }
    function rebuildItems() {
        items.splice(0, items.length, ...document.pages.map((current, index) => ({ selected: false, page: current, index })));
        updateRowPositions();
        refreshCollectionView();
    }
    function getPageNumber(item: Item) {
        return reordering && reorderNumbers ? (reorderNumbers.get(item.page.id) ?? item.index + 1) : item.index + 1;
    }
    // the collection view moved the item in the source already: only the rows around the move can change place
    function onItemReordered(event: CollectionViewReorderEventData) {
        const from = Math.min(event.index, event.data.targetIndex);
        const to = Math.max(event.index, event.data.targetIndex);
        updateRowPositions(from - 1, to + 1);
    }
    function startItemDragging(item: Item, event) {
        collectionView?.nativeView?.startDragging(items.indexOf(item), event.getActivePointers()[0]);
    }
    async function renameDocument() {
        try {
            const RenameDocumentSheet = (await import('~/components/view/RenameDocumentSheet.svelte')).default;
            await showBottomSheet({
                parent: page,
                view: RenameDocumentSheet,
                windowSoftInputMode: SHEET_PAN_SOFT_INPUT_MODE,
                ignoreTopSafeArea: true,
                props: { document }
            });
        } catch (error) {
            showError(error);
        }
    }
    async function moveToFolder() {
        try {
            const MoveToFolderSheet = (await import('~/components/common/MoveToFolderSheet.svelte')).default;
            const folderName = await showBottomSheet({
                view: MoveToFolderSheet,
                windowSoftInputMode: SHEET_PAN_SOFT_INPUT_MODE,
                ignoreTopSafeArea: true,
                props: {
                    folders: (await documentsService.folderRepository.findAllFolders()).filter((f) => f.name !== 'none'),
                    currentFolder: undefined
                }
            });
            if (typeof folderName === 'string') {
                await document.setFolder({ folderName: folderName || undefined });
            }
        } catch (error) {
            showError(error);
        }
    }

    async function runDocumentOption(id: string) {
        try {
            switch (id) {
                case 'rename':
                    await renameDocument();
                    break;
                case 'select':
                    selectAll();
                    break;
                case 'reorder':
                    // the list reorders in place; the grid keeps the sheet
                    if (asList) {
                        startReordering();
                    } else {
                        await reorderPages();
                    }
                    break;
                case 'move_folder':
                    await moveToFolder();
                    break;
                case 'ocr':
                    await detectOCR({ documents: [document] });
                    break;
                case 'show_ocr':
                    await showOCRData(document);
                    break;
                case 'transform':
                    await transformPages({ documents: [document] });
                    break;
                case 'recompress_images':
                    await recompressImages({ documents: [document] });
                    break;
                case 'delete_originals':
                    await deleteOriginalImages({ documents: [document] });
                    break;
                case 'delete':
                    await deleteDoc();
                    break;
            }
        } catch (error) {
            showError(error);
        }
    }
    async function runSelectionOption(id: string) {
        try {
            let result;
            switch (id) {
                case 'select_all':
                    selectAll();
                    break;
                case 'show_ocr':
                    await showOCRData(document, getSelectedPages(items, document)[0]?.pageIndex);
                    break;
                case 'ocr':
                    result = await detectOCR({ pages: getSelectedPages(items, document) });
                    break;
                case 'transform':
                    result = await transformPages({ pages: getSelectedPages(items, document) });
                    break;
                case 'recompress_images':
                    result = await recompressImages({ pages: getSelectedPages(items, document) });
                    break;
                case 'delete_originals':
                    result = await deleteOriginalImages({ pages: getSelectedPages(items, document) });
                    break;
                case 'delete':
                    result = await deleteSelectedPages();
                    break;
            }
            if (result) {
                unselectAll();
            }
        } catch (error) {
            showError(error);
        }
    }

    const runAddOption = tryCatchFunction(
        async (id: string) => {
            switch (id) {
                case 'camera':
                    await addPages();
                    break;
                case 'files':
                    await importAndScanImage({ document, importPDFs: true, canGoToView: false });
                    break;
                case 'import_image':
                    await importAndScanImage({ canGoToView: false, forceGalleryPick: true, document, importPDFs: false });
                    break;
                case 'import_document': {
                    const component = (await import('~/components/common/DocumentPicker.svelte')).default;
                    const result: OCRDocument[] = await showModal({
                        page: component,
                        fullscreen: true,
                        props: {}
                    });
                    if (result?.length) {
                        await showLoading(lc('importing'));
                        const imported = result
                            .reduce((acc, v) => acc.concat(v.pages), [])
                            .map((current: OCRPage) => {
                                const { id, ...others } = current.toJSON();
                                return { ...others };
                            });
                        await document.addPages(imported);
                    }
                    break;
                }
            }
        },
        null,
        hideLoading
    );
</script>

<appPage bind:this={page} id="documentView" android:statusBarStyle={selectionBar.statusBarStyle}>
    <appBar
        {bottomItems}
        android:backgroundColor={selectionBar.backgroundColor ?? colorBackground}
        color={selectionBar.color}
        iosIconRenderingMode="alwaysTemplate"
        scrollBehavior="lift"
        scrollTargetId="documentPages"
        size={$isLandscape ? 'small' : 'large'}
        subtitle={nbSelected === 0 && !reordering ? subtitle : null}
        title={reordering ? lc('reorder_pages') : nbSelected > 0 ? lcp('selected', nbSelected) : title}
        titleAlignment="leading"
        ios:translucent={true}
        on:titleTap={() => nbSelected === 0 && !reordering && renameDocument()}
    >
        {#if __ANDROID__}
            <navigationButton
                {...{ 'android.systemIcon': nbSelected > 0 || reordering ? 'ic_menu_close_clear_cancel' : 'ic_menu_back' }}
                on:tap={nbSelected > 0 ? unselectAll : reordering ? cancelReorder : onGoBack}
            />
        {/if}
        {#if nbSelected > 0}
            {#if __IOS__}
                <appBarItem ios.position="right" prominent={true} text={lc('cancel')} on:tap={unselectAll} />
            {:else}
                <appBarItem icon={appIcon('export')} menu={exportMenu} text={lc('share')} />
                <appBarItem icon={appIcon('delete')} text={lc('delete')} on:tap={() => runSelectionOption('delete')} />
                <appBarItem icon={appIcon('more')} menu={selectionMenu} />
            {/if}
        {:else if reordering}
            {#if __IOS__}
                <appBarItem ios.position="right" text={lc('cancel')} on:tap={cancelReorder} />
                <appBarItem ios.position="right" prominent={true} text={lc('save')} on:tap={saveReorder} />
            {:else}
                <appBarItem icon={appIcon('check')} text={lc('save')} on:tap={saveReorder} />
            {/if}
        {:else}
            <!-- the items are added in the order they are made: a new one would come after the others, all of them are made again -->
            {#key $isLandscape}
                {#if __IOS__ && !$isLandscape}
                    <!-- the large title is not tappable: the small one is (it needs the room of the button) -->
                    <appBarItem hideWhenTitleCollapsed={true} icon={appIcon('rename')} ios.position="right" text={lc('rename')} on:tap={renameDocument} />
                {/if}
                <appBarItem icon={appIcon(favorite ? 'favorite_on' : 'favorite_off')} ios.position="right" text={lc('toggle_favorite')} on:tap={toggleFavorite} />
                {#if __ANDROID__}
                    <appBarItem icon={appIcon('add')} menu={addMenu} text={lc('add')} />
                    <appBarItem icon={appIcon('view_style')} menu={viewStyleMenu} text={lc('view_style')} />
                {/if}
                <appBarItem icon={appIcon('more')} ios.position="right" menu={documentMenu} />
            {/key}
        {/if}
    </appBar>
    <gridlayout class="pageContent" rows="auto,auto,*">
        <wraplayout margin="0 16 4 16" row={1} visibility={nbSelected === 0 && !reordering && services.length ? 'visible' : 'collapsed'}>
            {#each services as service (service.type)}
                <uisurface class="cardChip" height={24} margin="0 6 6 0">
                    <stacklayout orientation="horizontal" padding="0 10" verticalAlignment="center">
                        <gridlayout backgroundColor={service.color} borderRadius={4.5} height={9} marginRight={5} verticalAlignment="center" width={9} />
                        <label fontSize={12} fontWeight="600" text={getSyncedServiceTitle(service.type)} verticalAlignment="center" />
                    </stacklayout>
                </uisurface>
            {/each}
        </wraplayout>
        <collectionview
            bind:this={collectionView}
            id="documentPages"
            {colWidth}
            {itemTemplateSelector}
            {items}
            ios:autoReloadItemOnLayout={true}
            paddingBottom={Math.max($windowInset.bottom, 88)}
            paddingLeft={contentPadding}
            paddingRight={contentPadding}
            reorderEnabled={reordering}
            row={2}
            on:itemReordered={onItemReordered}
        >
            <Template key="grid" let:item>
                <DocumentPageTile
                    documentId={document.id}
                    index={item.index}
                    page={item.page}
                    radius={tileRadius}
                    selected={item.selected}
                    width={itemWidth}
                    on:tap={() => onItemTap(item)}
                    on:longPress={() => toggleSelection(item)}
                />
            </Template>
            <Template key="list" let:item>
                <DocumentPageRow
                    documentId={document.id}
                    {expanded}
                    number={getPageNumber(item)}
                    onItemLongPress={() => toggleSelection(item)}
                    onItemTap={() => onItemTap(item)}
                    page={item.page}
                    position={item.position}
                    {reordering}
                    selected={item.selected}
                    {selectionMode}
                    startDragging={(event) => startItemDragging(item, event)}
                />
            </Template>
        </collectionview>
    </gridlayout>
    <appPageOverlay>
        {#if __ANDROID__ && nbSelected === 0 && !reordering}
            <stacklayout bind:this={fabHolder} class="fabHolder" marginBottom={Math.min(60, $windowInset.bottom)} orientation="horizontal">
                <uibutton class="addFab" {...{ src: appIcon('export') }} variant="contained" verticalAlignment="center" on:tap={showExportMenu} />
                <uifloatingactionbutton
                    class="scanFab"
                    backgroundColor={colorPrimaryContainer}
                    color={colorOnPrimaryContainer}
                    shrinkOnScroll={collectionView?.nativeView}
                    src={appIcon($hasCamera ? 'camera' : 'add')}
                    text={lc('add')}
                    on:tap={(event) => ($hasCamera ? addPages() : showMenuAbove(event, addMenu))}
                    on:longPress={() => addPages(true)}
                />
            </stacklayout>
        {/if}
    </appPageOverlay>
</appPage>
