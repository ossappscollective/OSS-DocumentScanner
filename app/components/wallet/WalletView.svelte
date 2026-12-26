<script context="module" lang="ts">
    import { NativeViewElementNode } from '@nativescript-community/svelte-native/dom';
    import { AndroidActivityBackPressedEventData, Application, ApplicationSettings, CoreTypes, GridLayout, Page, ScrollEventData, ScrollView } from '@nativescript/core';
    import { showError } from '@shared/utils/showError';
    import { onDestroy, onMount, tick } from 'svelte';
    import { writable } from 'svelte/store';
    import CardPhotoFace from '~/components/list/CardPhotoFace.svelte';
    import CardTile, { tileRadius } from '~/components/list/CardTile.svelte';
    import CardTileFace from '~/components/list/CardTileFace.svelte';
    import PKPassCardCell from '~/components/pkpass/PKPassCardCell.svelte';
    import { lc } from '~/helpers/locale';
    import { qrcodeService } from '~/services/qrcode';
    import { loadWalletCards } from '~/services/wallet';
    import { getCardVariant } from '~/utils/cardCell';
    import { CARD_RATIO, DEFAULT_CARD_ALWAYS_SHOW_NAME, SETTINGS_CARD_ALWAYS_SHOW_NAME } from '~/utils/constants';
    import { getCurrentPassPage } from '~/utils/pkpass';
    import { onBackButton } from '~/utils/ui';
    import { colors, screenWidthDips, windowInset } from '~/variables';

    // as the full layout of the card list: the part of a card seen above the next one
    const STRIP_RATIO = 0.29;
    // the shown card is a bit under the top and taller, with its code in its bottom part.
    // The others make a pile at the bottom where each shows its top edge
    const SELECTED_TOP_RATIO = 0.1;
    const SELECTED_HEIGHT_RATIO = 1.4;
    const BARCODE_MARGIN = 12;
    const PILE_HEIGHT = 64;
    const PILE_STEP = 8;
    const PILE_MAX_EDGES = 4;
    const ANIMATION_DURATION = 400;
    // the Material 3 emphasized easing: fast start, soft landing
    const ANIMATION_CURVE = CoreTypes.AnimationCurve.cubicBezier(0.2, 0, 0, 1);
    // the pile cards go down one after another
    const PILE_STAGGER = 30;
    // the code comes in once the card has nearly stopped, with a small rise, and goes away before the card moves back
    const BARCODE_SHOW_DURATION = 200;
    const BARCODE_SHOW_DELAY = ANIMATION_DURATION - 100;
    const BARCODE_HIDE_DURATION = 120;
    const BARCODE_RISE = 8;

    // a newer animation cancels the running one: nothing to do then
    const ignoreCancel = () => {};
</script>

<script lang="ts">
    type WalletCards = Awaited<ReturnType<typeof loadWalletCards>>;

    /** the card to show when the page opens, the stack when undefined */
    export let selectedId: string;

    $: ({ colorOnBackground } = $colors);

    const nbColumns = writable(1);
    const alwaysShowNames = ApplicationSettings.getBoolean(SETTINGS_CARD_ALWAYS_SHOW_NAME, DEFAULT_CARD_ALWAYS_SHOW_NAME);
    // a card tile has a margin of 16 around the card
    const cardWidth = screenWidthDips - 32;
    const cardHeight = cardWidth * CARD_RATIO;
    const tileHeight = cardHeight + 32;
    const selectedTileHeight = cardHeight * SELECTED_HEIGHT_RATIO + 32;
    const stripHeight = tileHeight * STRIP_RATIO;
    // under the strip with the title
    const barcodeHeight = cardHeight * SELECTED_HEIGHT_RATIO - stripHeight - BARCODE_MARGIN;

    let page: NativeViewElementNode<Page>;
    let scrollView: NativeViewElementNode<ScrollView>;
    let barcodeView: NativeViewElementNode<GridLayout>;
    const cardViews: NativeViewElementNode<GridLayout>[] = [];
    let cards: WalletCards = [];
    let loaded = false;
    let viewportHeight = 0;
    // the scroll offset when a card was shown: the places of the shown card and of the pile depend on it
    let selectionOffset = 0;
    let barcodeSvg: string;
    // the taps during an animation are ignored
    let animating = false;

    $: items = cards.map((card) => ({ doc: card.document, selected: false }));
    $: selectedTop = selectionOffset + $windowInset.top + viewportHeight * SELECTED_TOP_RATIO;
    $: pileTop = selectionOffset + viewportHeight - PILE_HEIGHT - $windowInset.bottom;

    async function loadBarcode(id: string) {
        barcodeSvg = null;
        const card = cards.find((current) => current.document.id === id);
        if (!card) {
            return;
        }
        try {
            const svg = await qrcodeService.getQRCodeSVG(card.barcode, cardWidth);
            // another card may have been shown meanwhile
            if (id === selectedId) {
                barcodeSvg = svg;
            }
        } catch (error) {
            showError(error);
        }
    }

    function getCardTop(index: number) {
        return $windowInset.top + 16 + index * stripHeight;
    }

    // every card is moved from its place in the stack: to the top and taller when it is the shown one, else to the pile
    function placeCards(animated: boolean) {
        const selectedIndex = cards.findIndex((card) => card.document.id === selectedId);
        let pileIndex = 0;
        return Promise.all(
            cardViews.map((cardView, index) => {
                const view = cardView?.nativeView;
                if (!view) {
                    return null;
                }
                const tile = view.getChildAt(0);
                const height = selectedIndex === index ? selectedTileHeight : tileHeight;
                let translateY = 0;
                let delay = 0;
                if (selectedIndex === index) {
                    translateY = selectedTop - getCardTop(index);
                } else if (selectedIndex !== -1) {
                    delay = pileIndex * PILE_STAGGER;
                    translateY = pileTop + Math.min(pileIndex++, PILE_MAX_EDGES - 1) * PILE_STEP - getCardTop(index);
                }
                if (!animated) {
                    view.translateY = translateY;
                    tile.height = height;
                    return null;
                }
                return Promise.all([
                    view.animate({ translate: { x: 0, y: translateY }, delay, duration: ANIMATION_DURATION, curve: ANIMATION_CURVE }),
                    tile.height !== height ? tile.animate({ height, duration: ANIMATION_DURATION, curve: ANIMATION_CURVE }) : null
                ]);
            })
        ).catch(ignoreCancel);
    }

    function showBarcode(delay: number) {
        return barcodeView?.nativeView.animate({ opacity: 1, translate: { x: 0, y: 0 }, delay, duration: BARCODE_SHOW_DURATION, curve: CoreTypes.AnimationCurve.easeOut }).catch(ignoreCancel);
    }

    async function showCard(id: string) {
        if (animating) {
            return;
        }
        animating = true;
        try {
            if (id) {
                selectionOffset = scrollView.nativeView.verticalOffset;
                selectedId = id;
                loadBarcode(id);
                // the code area exists and the positions use the new offset
                await tick();
                await Promise.all([placeCards(true), showBarcode(BARCODE_SHOW_DELAY)]);
            } else {
                await barcodeView?.nativeView.animate({ opacity: 0, duration: BARCODE_HIDE_DURATION }).catch(ignoreCancel);
                selectedId = undefined;
                await tick();
                await placeCards(true);
            }
        } finally {
            animating = false;
        }
    }

    function onCardTap(id: string) {
        // the shown card or one of the pile goes back to the stack
        showCard(selectedId ? undefined : id);
    }

    async function refresh() {
        try {
            cards = await loadWalletCards();
            loaded = true;
            if (!cards.some((card) => card.document.id === selectedId)) {
                selectedId = undefined;
            }
            loadBarcode(selectedId);
            await tick();
            placeCards(false);
            showBarcode(0);
        } catch (error) {
            showError(error);
        }
    }

    async function onLayoutChanged() {
        const height = scrollView.nativeView.getActualSize().height;
        if (height !== viewportHeight) {
            viewportHeight = height;
            await tick();
            placeCards(false);
        }
    }

    function onScroll(event: ScrollEventData) {
        // the core scroll view can not be locked on Android (no isScrollEnabled): a scroll puts the card back in the stack
        if (selectedId && Math.abs(event.scrollY - selectionOffset) > 8) {
            showCard(undefined);
        }
    }

    const onAndroidBackButton = (data: AndroidActivityBackPressedEventData) =>
        onBackButton(page?.nativeView, () => {
            if (selectedId) {
                data.cancel = true;
                showCard(undefined);
            }
        });

    onMount(() => {
        if (__ANDROID__) {
            Application.android.on(Application.android.activityBackPressedEvent, onAndroidBackButton);
        }
        refresh();
    });
    onDestroy(() => {
        if (__ANDROID__) {
            Application.android.off(Application.android.activityBackPressedEvent, onAndroidBackButton);
        }
    });
</script>

<page bind:this={page} id="walletView" actionBarHidden={true} keepScreenAwake={!!selectedId} screenBrightness={selectedId ? 1 : -1} screenOrientation="portrait">
    <gridlayout>
        <scrollview bind:this={scrollView} on:layoutChanged={onLayoutChanged} on:scroll={onScroll}>
            <!-- all the cards in one cell: each is placed by its margin in the stack, and moved by its translation -->
            <gridlayout minHeight={viewportHeight} paddingBottom={$windowInset.bottom + 16}>
                {#each items as item, index (item.doc.id)}
                    <gridlayout bind:this={cardViews[index]} marginTop={getCardTop(index)} verticalAlignment="top">
                        <!-- its height is animated by placeCards -->
                        <CardTile height={tileHeight} {item} layout="full" {nbColumns} syncColors={[]} syncEnabled={false} on:tap={() => onCardTap(item.doc.id)}>
                            {#if getCardVariant(item) === 'pkpass'}
                                <PKPassCardCell borderRadius={tileRadius} {item} itemWidth={cardWidth} layout="full" pkpass={getCurrentPassPage(item.doc.pages)?.pkpass} />
                            {:else if getCardVariant(item) === 'photo'}
                                <CardPhotoFace {alwaysShowNames} {item} itemWidth={cardWidth} layout="full" {stripHeight} />
                            {:else}
                                <CardTileFace {item} layout="full" {stripHeight} />
                            {/if}
                        </CardTile>
                        {#if item.doc.id === selectedId}
                            <!-- white with a black code: the scanners read it in any theme -->
                            <gridlayout
                                bind:this={barcodeView}
                                backgroundColor="#ffffff"
                                borderRadius={tileRadius - BARCODE_MARGIN}
                                height={barcodeHeight}
                                isUserInteractionEnabled={false}
                                margin="0 {16 + BARCODE_MARGIN} {16 + BARCODE_MARGIN} {16 + BARCODE_MARGIN}"
                                opacity={0}
                                padding={BARCODE_MARGIN}
                                translateY={BARCODE_RISE}
                                verticalAlignment="bottom">
                                {#if barcodeSvg}
                                    <svgview src={barcodeSvg} stretch="aspectFit" />
                                {/if}
                            </gridlayout>
                        {/if}
                    </gridlayout>
                {/each}
            </gridlayout>
        </scrollview>
        {#if loaded && cards.length === 0}
            <label color={colorOnBackground} fontSize={18} margin={32} text={lc('no_card_found')} textAlignment="center" verticalAlignment="center" />
        {/if}
    </gridlayout>
</page>
