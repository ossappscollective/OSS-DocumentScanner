<script lang="ts">
    import SheetHeader from '~/components/common/SheetHeader.svelte';
    import ReorderPagesList from '~/components/view/ReorderPagesList.svelte';
    import { lc } from '~/helpers/locale';
    import type { OCRPage } from '~/models/OCRDocument';
    import { windowInset } from '~/variables';

    export let pages: OCRPage[];

    let rootView;
    let list: ReorderPagesList;

    // the sheet returns the new order of the page ids, nothing when it is cancelled
    function close(order?: string[]) {
        rootView.nativeView.bindingContext.closeCallback(order);
    }
</script>

<gesturerootview bind:this={rootView} padding="0 0 {$windowInset.bottom} 0" rows="auto,*">
    <SheetHeader doneText={lc('save')} onCancel={() => close()} onDone={() => close(list.getOrder())} title={lc('reorder_pages')} />
    <gridlayout row={1}>
        <ReorderPagesList bind:this={list} {pages} />
    </gridlayout>
</gesturerootview>
