<script lang="ts">
    import { Template } from '@nativescript-community/svelte-native/components';
    import { NativeViewElementNode } from '@nativescript-community/svelte-native/dom';
    import type { CollectionView } from '@nativescript-community/ui-collectionview';
    import { Utils } from '@akylas/nativescript';
    import { ObservableArray } from '@nativescript/core';
    import CardIcon from '~/components/common/CardIcon.svelte';
    import RotableImageView from '~/components/common/RotableImageView.svelte';
    import { lc } from '~/helpers/locale';
    import type { OCRPage } from '~/models/OCRDocument';
    import { appIcon } from '~/utils/appIcons';
    import { PAGE_THUMBNAIL_HEIGHT, PAGE_THUMBNAIL_WIDTH } from '~/utils/constants';
    import { colors } from '~/variables';

    $: ({ colorOnSurface, colorOnSurfaceVariant, colorSecondaryContainer, colorSurfaceContainerLow } = $colors);

    export let pages: OCRPage[];

    interface Row {
        page: OCRPage;
        number: number;
    }
    let collectionView: NativeViewElementNode<CollectionView>;
    const rows = new ObservableArray<Row>(pages.map((page, index) => ({ page, number: index + 1 })));

    export function getOrder() {
        const order: string[] = [];
        rows.forEach((row) => order.push(row.page.id));
        return order;
    }

    function startDragging(row: Row, event) {
        collectionView?.nativeElement.startDragging(rows.indexOf(row), event.getActivePointers()[0]);
    }
    function onHandleTouch(row: Row, event) {
        if (event.action === 'down') {
            startDragging(row, event);
        }
    }
</script>

<collectionview bind:this={collectionView} items={rows} reorderEnabled={true} rowHeight={72}>
    <Template let:item>
        <gridlayout backgroundColor={colorSurfaceContainerLow} columns="auto,*,auto" height={72} padding="0 0 0 16" on:longPress={(event) => startDragging(item, event)}>
            {#if item.page.imagePath}
                <RotableImageView
                    borderRadius={6}
                    decodeWidth={Utils.layout.toDevicePixels(PAGE_THUMBNAIL_WIDTH)}
                    height={PAGE_THUMBNAIL_HEIGHT}
                    item={item.page}
                    stretch="aspectFill"
                    verticalAlignment="center"
                    width={PAGE_THUMBNAIL_WIDTH} />
            {:else}
                <gridlayout backgroundColor={colorSecondaryContainer} borderRadius={6} height={PAGE_THUMBNAIL_HEIGHT} verticalAlignment="center" width={PAGE_THUMBNAIL_WIDTH}>
                    <CardIcon color={colorOnSurfaceVariant} horizontalAlignment="center" size={24} src={appIcon('qrcode')} verticalAlignment="center" />
                </gridlayout>
            {/if}
            <label col={1} color={colorOnSurface} fontSize={16} marginLeft={12} text={lc('page') + ' ' + item.number} verticalAlignment="center" />
            <!-- the handle starts the drag as soon as it is touched -->
            <gridlayout col={2} width={56} on:touch={(event) => onHandleTouch(item, event)}>
                <CardIcon color={colorOnSurfaceVariant} horizontalAlignment="center" size={20} src={appIcon('reorder')} verticalAlignment="center" />
            </gridlayout>
        </gridlayout>
    </Template>
</collectionview>
