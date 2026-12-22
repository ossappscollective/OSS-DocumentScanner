<script lang="ts">
    import { Utils } from '@akylas/nativescript';
    import CardChip from '~/components/common/CardChip.svelte';
    import CardIcon from '~/components/common/CardIcon.svelte';
    import RotableImageView from '~/components/common/RotableImageView.svelte';
    import GroupedRow from '~/components/list/GroupedRow.svelte';
    import { lc } from '~/helpers/locale';
    import type { OCRPage } from '~/models/OCRDocument';
    import { appIcon } from '~/utils/appIcons';
    import type { RowPosition } from '~/utils/groupedRows';
    import { computeStorageSizes } from '~/utils/originals';
    import { formatStorageSizes } from '~/utils/ui';
    import type { Readable } from 'svelte/store';
    import { colors } from '~/variables';

    /** the row and its thumbnail of the two list styles: the expanded one is taller, its image bigger */
    const ROW_SIZES = {
        list: { height: 84, thumbWidth: 48, thumbHeight: 62, thumbRadius: 9, dividerInset: 68 },
        expanded: { height: 120, thumbWidth: 68, thumbHeight: 96, thumbRadius: 12, dividerInset: 88 }
    } as const;

    export let page: OCRPage;
    export let documentId: string;
    export let number: number;
    export let selected: boolean;
    export let position: RowPosition;
    export let selectionMode: Readable<boolean>;
    export let reordering: boolean;
    export let expanded: boolean;
    /** starts the drag of the row, from the handle or a long press */
    export let startDragging: (event) => void;
    export let onItemTap: () => void;
    export let onItemLongPress: () => void;

    $: ({ colorOnSurface, colorOnSurfaceVariant } = $colors);
    $: sizes = ROW_SIZES[expanded ? 'expanded' : 'list'];

    function onHandleTouch(event) {
        if (event.action === 'down') {
            startDragging(event);
        }
    }
</script>

<!-- a page of the document view list: the grouped row of the main document list, with the number and size of the page -->
<GroupedRow
    dividerInset={sizes.dividerInset}
    height={sizes.height}
    item={{ selected, position }}
    {selectionMode}
    on:tap={() => !reordering && onItemTap()}
    on:longPress={(event) => (reordering ? startDragging(event) : onItemLongPress())}
>
    <RotableImageView
        id="imageView"
        borderRadius={sizes.thumbRadius}
        decodeWidth={Utils.layout.toDevicePixels(sizes.thumbWidth)}
        fadeDuration={100}
        height={sizes.thumbHeight}
        item={page}
        sharedTransitionTag="document_{documentId}_{page.id}"
        stretch="aspectFill"
        verticalAlignment="center"
        width={sizes.thumbWidth}
    />
    <stacklayout col={1} margin="0 12" verticalAlignment="center">
        <label color={colorOnSurface} fontSize={__IOS__ ? 17 : 16} fontWeight={__IOS__ ? '600' : '500'} lineBreak="end" maxLines={1} text={lc('page') + ' ' + number} />
        <label color={colorOnSurfaceVariant} fontSize={13} lineBreak="end" maxLines={1} text={formatStorageSizes(computeStorageSizes([page]))} />
        <wraplayout marginTop={5} orientation="horizontal" visibility={page.ocrData ? 'visible' : 'collapsed'}>
            <CardChip icon={appIcon('ocr')} />
        </wraplayout>
    </stacklayout>
    <!-- the handle starts the drag as soon as it is touched -->
    <gridlayout col={2} visibility={reordering ? 'visible' : 'collapsed'} width={56} on:touch={onHandleTouch}>
        <CardIcon color={colorOnSurfaceVariant} horizontalAlignment="center" size={20} src={appIcon('reorder')} verticalAlignment="center" />
    </gridlayout>
</GroupedRow>
