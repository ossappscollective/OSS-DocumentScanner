<script context="module" lang="ts">
    import { lc } from '@nativescript-community/l';
    import { SilentError } from '@akylas/nativescript-app-utils/error';
    import { showError } from '@shared/utils/showError';
    import type { BarcodeEncoding } from '~/utils/barcodeInput';
    import { pickColor } from '~/utils/ui';
    import { colors } from '~/variables';
    import CardEditCodeRow from '~/components/view/CardEditCodeRow.svelte';
    import FormTextField from '~/components/common/FormTextField.svelte';
    import SheetHeader from '../common/SheetHeader.svelte';
</script>

<script lang="ts">
    let { colorOnBackground, colorOutline, colorPrimary } = $colors;
    $: ({ colorOnBackground, colorOutline, colorPrimary } = $colors);

    export let name = null;
    export let color = colorPrimary;
    /** back, a tap outside and a drag down close the barcode editor which replaces the sheet, not the sheet */
    export let dismissGuard: { closeForm?: () => boolean } = {};
    // the barcode is optional: a card can be only a name and a color
    let barcode: { original: object; text: string; format: string; widthMm?: number; encoding?: BarcodeEncoding } = null;
    let barcodeEditor: any = null;
    let rootView;

    function close() {
        rootView.nativeView.bindingContext.closeCallback();
    }

    async function add() {
        try {
            if (!name || !color) {
                throw new SilentError(lc('need_fill_name_color'));
            }
            rootView.nativeView.bindingContext.closeCallback({
                name,
                code: barcode?.text,
                codeFormat: barcode?.format,
                widthMm: barcode?.widthMm,
                encoding: barcode?.encoding,
                color
            });
        } catch (error) {
            showError(error);
        }
    }

    // the sheet is small for the name and the color: the editor of the barcode needs all the height
    function closeBarcodeEditor() {
        barcodeEditor = null;
        rootView?.nativeView?.setBottomSheetDetentIndex(0);
    }
    async function editBarcode() {
        try {
            barcodeEditor = (await import('~/components/qrcode/BarcodeEditor.svelte')).default;
            rootView?.nativeView?.setBottomSheetDetentIndex(1);
        } catch (error) {
            showError(error);
        }
    }
    function onBarcodeEditorClose(result?: { format: string; text: string; widthMm?: number; encoding?: BarcodeEncoding }) {
        closeBarcodeEditor();
        if (result) {
            barcode = { original: {}, ...result };
        }
    }
    dismissGuard.closeForm = () => {
        const formOpen = !!barcodeEditor;
        if (formOpen) {
            closeBarcodeEditor();
        }
        return formOpen;
    };

    async function changeColor(event) {
        try {
            color = (await pickColor(color, { anchor: event.object }))?.hex;
        } catch (error) {
            showError(error);
        }
    }
</script>

<gesturerootview bind:this={rootView} rows="auto,*">
    {#if barcodeEditor}
        <svelte:component this={barcodeEditor} format={barcode?.format} onClose={onBarcodeEditorClose} rowSpan={2} text={barcode?.text} widthMm={barcode?.widthMm} encoding={barcode?.encoding} />
    {/if}
    <SheetHeader doneEnabled={name?.length > 0} doneText={lc('add')} onCancel={close} onDone={add} title={lc('create')} visibility={barcodeEditor ? 'collapse' : 'visible'} />
    <gridlayout columns="*,auto" padding="0 16 16 16" row={1} rows="auto,auto,auto" visibility={barcodeEditor ? 'collapse' : 'visible'}>
        <FormTextField colSpan={2} label={lc('name')} bind:text={name} />
        <gridlayout class="formRow" colSpan={2} columns="*,auto" row={1} on:tap={changeColor}>
            <label color={colorOnBackground} fontSize={17} margin="0 4" text={lc('color')} verticalAlignment="center" />
            <absolutelayout backgroundColor={color} borderColor={colorOutline} borderRadius="50%" borderWidth={2} col={1} height={40} verticalAlignment="center" width={40} />
        </gridlayout>
        {#if barcode}
            <CardEditCodeRow code={barcode} colSpan={2} margin="8 0 0 0" onEdit={editBarcode} onRemove={() => (barcode = null)} row={2} />
        {:else}
            <uibutton colSpan={2} height={44} margin="8 0 0 0" row={2} text={lc('create_barcode')} variant="outline" on:tap={editBarcode} />
        {/if}
    </gridlayout>
</gesturerootview>
