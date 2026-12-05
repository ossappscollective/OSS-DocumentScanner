<script lang="ts">
    import { showError } from '@shared/utils/showError';
    import { closeModal } from '@shared/utils/svelte/ui';
    import ReorderPagesList from '~/components/view/ReorderPagesList.svelte';
    import { lc } from '~/helpers/locale';
    import { OCRDocument } from '~/models/OCRDocument';
    import { appIcon } from '~/utils/appIcons';
    import { colors, windowInset } from '~/variables';

    $: ({ colorBackground, colorOnBackground } = $colors);

    export let document: OCRDocument;
    let list: ReorderPagesList;

    // the document only changes on save
    async function save() {
        try {
            const order = list.getOrder();
            if (order.some((id, index) => id !== document.pages[index].id)) {
                await document.save({ pagesOrder: order }, true);
            }
            closeModal(true);
        } catch (error) {
            showError(error);
        }
    }
    function close() {
        closeModal(false);
    }
</script>

<frame id="reorderPagesFrame">
    <appPage id="reorderPages">
        <appBar color={colorOnBackground} iosIconRenderingMode="alwaysTemplate" size="small" title={lc('reorder_pages')}>
            {#if __ANDROID__}
                <navigationButton {...{ 'android.systemIcon': 'ic_menu_close_clear_cancel' }} on:tap={close} />
                <appBarItem text={lc('save')} on:tap={save} />
            {:else}
                <appBarItem icon={appIcon('close')} text={lc('close')} on:tap={close} />
                <appBarItem ios.position="right" prominent={true} text={lc('save')} on:tap={save} />
            {/if}
        </appBar>
        <gridlayout class="pageContent" backgroundColor={colorBackground} android:paddingBottom={$windowInset.bottom}>
            <ReorderPagesList bind:this={list} pages={document.pages} />
        </gridlayout>
    </appPage>
</frame>
