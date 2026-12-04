<script lang="ts">
    import { share } from '@akylas/nativescript-app-utils/share';
    import { Template } from '@nativescript-community/svelte-native/components';
    import { NativeViewElementNode } from '@nativescript-community/svelte-native/dom';
    import type { CollectionView } from '@nativescript-community/ui-collectionview';
    import type { Pager } from '@nativescript-community/ui-pager';
    import type { TextView } from '@nativescript-community/ui-textview';
    import { Color, ObservableArray, Utils } from '@nativescript/core';
    import { showError } from '@shared/utils/showError';
    import { closeModal } from '@shared/utils/svelte/ui';
    import { OCRData } from 'plugin-documentdetector';
    import { tick } from 'svelte';
    import { writable } from 'svelte/store';
    import OCRPageView from '~/components/ocr/OCRPageView.svelte';
    import { mergeBlockUp, removeBlock, setBlockText } from '~/components/ocr/OCRDataUpdater';
    import { OCRViewState } from '~/components/ocr/OCROverlay';
    import { lc } from '~/helpers/locale';
    import { isEInk } from '~/helpers/theme';
    import { OCRDocument } from '~/models/OCRDocument';
    import { appIcon } from '~/utils/appIcons';
    import { copyOCRToClipboard } from '~/utils/ui';
    import { actionBarHeight, colors, fonts, windowInset } from '~/variables';

    let { colorOnPrimary, colorOnSurface, colorOnSurfaceVariant, colorOutlineVariant, colorPrimary, colorSurface, colorSurfaceContainerLow } = $colors;
    // technique for only specific properties to get updated on store change
    $: ({ colorOnPrimary, colorOnSurface, colorOnSurfaceVariant, colorOutlineVariant, colorPrimary, colorSurface, colorSurfaceContainerLow } = $colors);
    const visualState = isEInk ? $colors.colorBackground : 'black';
    const textColor = isEInk ? $colors.colorOnBackground : 'white';

    export let document: OCRDocument;
    // the page of the document to show first, the others with text are a swipe away
    export let pageIndex: number = 0;

    interface OCRItem {
        pageIndex: number;
        imagePath: string;
        rotation: number;
        ocrData: OCRData;
    }
    let items: OCRItem[] = document.pages
        .map((page, index) => ({ pageIndex: index, imagePath: page.imagePath, rotation: page.rotation ?? 0, ocrData: page.ocrData }))
        .filter((item) => item.imagePath && item.ocrData);
    const startIndex = Math.max(
        0,
        items.findIndex((item) => item.pageIndex === pageIndex)
    );
    // the data of each page as it was saved: what is edited is in `items`
    let saved = items.map((item) => item.ocrData);

    // the image and the text share the screen: both, or one of them
    type Mode = 'image' | 'split' | 'text';
    interface Line {
        text: string;
        selected: boolean;
        editing: boolean;
    }
    // the icon is a glyph of the icon font: one label with two spans, the spaces are the gap before the text
    const MODES: { value: Mode; icon: string }[] = [
        { value: 'image', icon: 'mdi-image  ' },
        { value: 'split', icon: 'mdi-view-split-horizontal  ' },
        { value: 'text', icon: 'mdi-text-long  ' }
    ];
    // a long line grows the chip of the image up to there, then it scrolls
    const CHIP_MAX_LINES = 5;
    // the number of a line is at the height of the first line of its field: on Android the field has a padding of its own
    const NUMBER_MARGIN_TOP = __IOS__ ? 2 : 13;
    let mode: Mode = 'split';
    const modeLabels = { image: lc('ocr_view_image'), split: lc('ocr_view_split'), text: lc('ocr_view_text') };

    let collectionView: NativeViewElementNode<CollectionView>;
    let currentIndex = startIndex;
    // a change of state replaces the line: only its row is measured again. What is typed changes it in place, so that the row is not reloaded under the cursor
    let lines = getLines(currentIndex);
    let editingIndex = -1;
    // what is typed and not yet in the data of the page
    let draft: { index: number; text: string } = null;
    const viewState = writable<OCRViewState>({ page: items[startIndex]?.pageIndex, block: -1, showText: false, version: 0 });

    $: dirty = !!draft || items.some((item, index) => item.ocrData !== saved[index]);
    $: selectedBlock = $viewState.block;
    $: selectedText = lines.getItem(selectedBlock)?.text;
    // the image is under the translucent bar
    $: topInset = $actionBarHeight + $windowInset.top;
    $: rows = mode === 'image' ? '*,auto,0' : mode === 'text' ? `${topInset},auto,*` : '3*,auto,2*';

    function updateLine(index: number, changes: Partial<Line>) {
        const line = lines.getItem(index);
        if (line) {
            lines.setItem(index, { ...line, ...changes });
        }
    }

    let selectedLine = -1;
    $: showSelection(selectedBlock);
    // svelte does not flush inside a flush: the rows only follow the lines when they change out of the update that ran this
    async function showSelection(block: number) {
        await tick();
        if (block !== selectedBlock) {
            return;
        }
        if (lines.getItem(selectedLine)?.selected) {
            updateLine(selectedLine, { selected: false });
        }
        selectedLine = block;
        updateLine(block, { selected: true });
    }

    function getLines(index: number) {
        return new ObservableArray<Line>((items[index]?.ocrData.blocks ?? []).map((block) => ({ text: block.text, selected: false, editing: false })));
    }

    // what is typed goes to the data: the overlay, the full text and the saving use it
    function commitDraft() {
        if (!draft) {
            return;
        }
        const { index, text } = draft;
        draft = null;
        applyData(setBlockText(items[currentIndex].ocrData, index, text));
    }

    function applyData(ocrData: OCRData) {
        items[currentIndex].ocrData = ocrData;
        items = items;
        viewState.update((state) => ({ ...state, version: state.version + 1 }));
    }

    function onSelectedIndex(event: { object: Pager }) {
        stopEdit();
        currentIndex = event.object.selectedIndex;
        lines = getLines(currentIndex);
        viewState.update((state) => ({ ...state, page: items[currentIndex].pageIndex, block: -1 }));
    }

    function selectLine(index: number) {
        if (editingIndex !== -1 && editingIndex !== index) {
            stopEdit();
        }
        viewState.update((state) => ({ ...state, block: index }));
    }

    // a box of the image: its line of text is shown
    function onBlockSelected(event: CustomEvent<number>) {
        const block = event.detail;
        selectLine(block);
        if (block !== -1 && mode !== 'image') {
            collectionView?.nativeView?.scrollToIndex(block, true);
        }
    }

    // the field of a line takes the focus, with the cursor after the text, once it is editable
    function focusWhenEditing(node: NativeViewElementNode<TextView>, editing: boolean) {
        const focus = async (value: boolean) => {
            if (value) {
                await tick();
                const view = node.nativeView;
                view.requestFocus();
                view.setSelection(view.text.length);
            }
        };
        focus(editing);
        return { update: focus };
    }

    // the field has the height of its text: its own scrolling would take the touches of the list
    function fixedField(node: NativeViewElementNode<TextView>) {
        const view = node.nativeView;
        const apply = () => {
            if (__IOS__) {
                view.nativeViewProtected.scrollEnabled = false;
            }
        };
        if (view.nativeViewProtected) {
            apply();
        } else {
            view.once('loaded', apply);
        }
    }

    function startEdit(index: number) {
        selectLine(index);
        editingIndex = index;
        updateLine(index, { editing: true });
    }

    function stopEdit() {
        const index = editingIndex;
        if (index === -1) {
            return;
        }
        commitDraft();
        editingIndex = -1;
        updateLine(index, { editing: false });
        Utils.dismissSoftInput();
    }

    function cancelEdit() {
        const index = editingIndex;
        const line = lines.getItem(index);
        if (line) {
            draft = null;
            line.text = items[currentIndex].ocrData.blocks[index]?.text ?? '';
        }
        stopEdit();
    }

    function onLineBlur(index: number) {
        if (editingIndex === index) {
            stopEdit();
        }
    }

    function onLineTextChange(index: number, value: string) {
        // setting the text of a field also sends the event: only what the user types is a change
        if (editingIndex !== index || value === lines.getItem(index).text) {
            return;
        }
        if (draft && draft.index !== index) {
            commitDraft();
        }
        lines.getItem(index).text = value;
        lines = lines;
        draft = { index, text: value };
    }

    // the lines are no more the same: the list is loaded again
    function changeLines(update: (ocrData: OCRData, index: number) => OCRData) {
        const index = editingIndex;
        stopEdit();
        applyData(update(items[currentIndex].ocrData, index));
        lines = getLines(currentIndex);
        viewState.update((state) => ({ ...state, block: -1 }));
    }

    const deleteLine = () => changeLines(removeBlock);
    const mergeLineUp = () => changeLines(mergeBlockUp);

    function copyLine(index: number) {
        try {
            copyOCRToClipboard(lines.getItem(index).text);
        } catch (error) {
            showError(error);
        }
    }

    async function shareLine(index: number) {
        try {
            await share({ message: lines.getItem(index).text });
        } catch (error) {
            showError(error);
        }
    }

    // the list is as small as nothing in the image mode: it goes to the selected line when it has its size
    let scrollToSelection = false;
    function setMode(value: Mode) {
        stopEdit();
        scrollToSelection = value !== 'image' && selectedBlock !== -1;
        mode = value;
    }

    function onListLayout() {
        if (scrollToSelection) {
            scrollToSelection = false;
            collectionView?.nativeView?.scrollToIndex(selectedBlock, false);
        }
    }

    function toggleShowTextOnImage() {
        viewState.update((state) => ({ ...state, showText: !state.showText }));
    }

    function close() {
        closeModal(false);
    }

    function copyText() {
        try {
            commitDraft();
            copyOCRToClipboard(items[currentIndex].ocrData.text);
        } catch (error) {
            showError(error);
        }
    }

    // saves every page whose text was edited
    async function saveEdit() {
        try {
            commitDraft();
            for (let index = 0; index < items.length; index++) {
                const { ocrData, pageIndex } = items[index];
                if (ocrData === saved[index]) {
                    continue;
                }
                await document.updatePage(pageIndex, { ocrData }, false, true, true);
                saved[index] = ocrData;
            }
            saved = saved;
        } catch (error) {
            showError(error);
        }
    }
</script>

<appPage backgroundColor={visualState} statusBarStyle={isEInk ? undefined : 'dark'}>
    <appBar
        color={textColor}
        iosIconRenderingMode="alwaysTemplate"
        size="small"
        title={items.length > 1 ? `${currentIndex + 1} / ${items.length}` : ''}
        translucent={true}
        android:backgroundColor="transparent"
    >
        {#if __ANDROID__}
            <navigationButton {...{ 'android.systemIcon': 'ic_menu_close_clear_cancel' }} on:tap={close} />
        {:else}
            <appBarItem icon={appIcon('close')} text={lc('close')} on:tap={close} />
        {/if}
        <appBarItem icon={appIcon('ocr_overlay')} ios.position="right" text={lc('ocr_show_text_on_image')} on:tap={toggleShowTextOnImage} />
        <appBarItem icon={appIcon('copy')} ios.position="right" text={lc('copy')} on:tap={copyText} />
        <appBarItem {...{ isEnabled: dirty }} icon={appIcon('save')} ios.position="right" text={lc('save')} on:tap={saveEdit} />
    </appBar>
    <gridlayout {rows}>
        <gridlayout paddingTop={topInset} visibility={mode === 'text' ? 'collapse' : 'visible'}>
            <pager {items} selectedIndex={currentIndex} on:selectedIndexChange={onSelectedIndex}>
                <Template let:item>
                    <OCRPageView {item} state={viewState} on:blockSelected={onBlockSelected} />
                </Template>
            </pager>
            {#if mode === 'image' && selectedText !== undefined}
                <!-- the line of the selected box: read it, copy it or edit it -->
                <gridlayout backgroundColor={colorSurfaceContainerLow} borderRadius={12} columns="*,auto" margin="0 12 12 12" padding="8 4 8 16" verticalAlignment="bottom">
                    <textview
                        color={colorOnSurface}
                        editable={editingIndex === selectedBlock}
                        fontSize={14}
                        maxLines={CHIP_MAX_LINES}
                        padding={0}
                        {...{ selectable: false }}
                        text={selectedText}
                        variant="none"
                        verticalAlignment="middle"
                        on:blur={() => onLineBlur(selectedBlock)}
                        on:textChange={(event) => onLineTextChange(selectedBlock, event.value)}
                        use:focusWhenEditing={editingIndex === selectedBlock}
                    />
                    <stacklayout col={1} orientation="horizontal" verticalAlignment="center">
                        {#if editingIndex === selectedBlock}
                            <uibutton accessibilityLabel={lc('cancel')} {...{ src: appIcon('close') }} height={40} variant="text" width={48} on:tap={cancelEdit} />
                            <uibutton accessibilityLabel={lc('done')} {...{ src: appIcon('check') }} height={40} variant="text" width={48} on:tap={stopEdit} />
                        {:else}
                            <uibutton accessibilityLabel={lc('copy')} {...{ src: appIcon('copy') }} height={40} variant="text" width={48} on:tap={() => copyLine(selectedBlock)} />
                            <uibutton accessibilityLabel={lc('edit')} {...{ src: appIcon('edit') }} height={40} variant="text" width={48} on:tap={() => startEdit(selectedBlock)} />
                        {/if}
                    </stacklayout>
                </gridlayout>
            {/if}
        </gridlayout>
        <gridlayout
            backgroundColor={colorSurface}
            borderBottomWidth={0.5}
            borderColor={colorOutlineVariant}
            borderTopWidth={0.5}
            columns="*,auto,*"
            height={44}
            marginBottom={mode === 'image' ? $windowInset.bottom : 0}
            row={1}
        >
            <stacklayout col={1} orientation="horizontal" verticalAlignment="center">
                {#each MODES as { icon, value }}
                    <uibutton
                        backgroundColor={mode === value ? colorPrimary : 'transparent'}
                        color={mode === value ? colorOnPrimary : colorPrimary}
                        height={36}
                        variant="text"
                        on:tap={() => setMode(value)}
                    >
                        <cspan fontFamily={$fonts.mdi} fontSize={16} text={icon} />
                        <cspan text={modeLabels[value]} />
                    </uibutton>
                {/each}
            </stacklayout>
        </gridlayout>
        <collectionview
            bind:this={collectionView}
            id="ocrLines"
            backgroundColor={colorSurface}
            items={lines}
            row={2}
            android:paddingBottom={$windowInset.bottom}
            ios:animateItemUpdate={false}
            ios:autoReloadItemOnLayout={true}
            on:layoutChanged={onListLayout}
        >
            <Template let:index let:item>
                <gridlayout
                    backgroundColor={item.selected ? new Color(colorPrimary).setAlpha(46).hex : 'transparent'}
                    columns="32,*"
                    rows="12,auto,auto,12"
                    on:longPress={() => copyLine(index)}
                    on:tap={() => selectLine(index)}
                >
                    <stacklayout backgroundColor={colorPrimary} horizontalAlignment="left" rowSpan={4} visibility={item.selected ? 'visible' : 'collapsed'} width={3} />
                    <label color={colorOnSurfaceVariant} fontSize={11} marginTop={NUMBER_MARGIN_TOP} row={1} text={index + 1} textAlignment="center" verticalAlignment="top" />
                    <textview
                        backgroundColor="transparent"
                        col={1}
                        color={colorOnSurface}
                        editable={item.editing && mode !== 'image'}
                        fontSize={16}
                        marginRight={12}
                        padding={0}
                        row={1}
                        {...{ selectable: false }}
                        text={item.text}
                        variant="none"
                        on:blur={() => onLineBlur(index)}
                        on:textChange={(event) => onLineTextChange(index, event.value)}
                        use:fixedField
                        use:focusWhenEditing={item.editing && mode !== 'image'}
                    />
                    <stacklayout col={1} horizontalAlignment="right" orientation="horizontal" row={2} visibility={item.editing && mode !== 'image' ? 'visible' : 'collapsed'}>
                        <uibutton accessibilityLabel={lc('delete')} {...{ src: appIcon('delete') }} height={40} variant="text" width={48} on:tap={deleteLine} />
                        <uibutton isEnabled={index > 0} text={lc('ocr_merge_up')} variant="text" on:tap={mergeLineUp} />
                        <uibutton text={lc('cancel')} variant="text" on:tap={cancelEdit} />
                        <uibutton text={lc('done')} variant="text" on:tap={stopEdit} />
                    </stacklayout>
                    <stacklayout col={1} horizontalAlignment="right" orientation="horizontal" row={2} visibility={item.selected && !(item.editing && mode !== 'image') ? 'visible' : 'collapsed'}>
                        <uibutton accessibilityLabel={lc('edit')} {...{ src: appIcon('edit') }} height={40} variant="text" width={48} on:tap={() => startEdit(index)} />
                        <uibutton accessibilityLabel={lc('copy')} {...{ src: appIcon('copy') }} height={40} variant="text" width={48} on:tap={() => copyLine(index)} />
                        <uibutton accessibilityLabel={lc('share')} {...{ src: appIcon('share') }} height={40} variant="text" width={48} on:tap={() => shareLine(index)} />
                    </stacklayout>
                </gridlayout>
            </Template>
        </collectionview>
    </gridlayout>
</appPage>
