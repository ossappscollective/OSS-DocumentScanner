<script lang="ts">
    import { lc } from '@nativescript-community/l';
    import { TextField } from '@nativescript-community/ui-textfield';
    import type { PropertyChangeData } from '@nativescript/core';
    import { onMount } from 'svelte';
    import FormTextField from '~/components/common/FormTextField.svelte';
    import SvgView from '~/components/common/SVGView.svelte';
    import CardEditDeleteButton from '~/components/view/CardEditDeleteButton.svelte';
    import { qrcodeService } from '~/services/qrcode';
    import { getBarcodeInputRule, sanitizeBarcodeInput, sanitizeBarcodeWidth } from '~/utils/barcodeInput';

    export let code: { original: any; text: string; widthMm?: number };
    export let onRemove: () => void;

    const format: string = code.original.format;
    const rule = getBarcodeInputRule(format);
    let svg: string;
    let error: string;

    async function update(text: string) {
        try {
            svg = await qrcodeService.getQRCodeSVG({ ...code.original, text }, 100, 'black');
            error = svg?.length ? undefined : lc('unsupported_barcode_value');
        } catch (err) {
            svg = null;
            error = lc('unsupported_barcode_value');
        }
    }
    function onTextChange(event: PropertyChangeData) {
        const value = event.value as string;
        const text = sanitizeBarcodeInput(format, value);
        if (text !== value && event.object instanceof TextField) {
            event.object.text = text;
        }
        code.text = text;
        update(text);
    }
    function onWidthChange(event: PropertyChangeData) {
        code.widthMm = sanitizeBarcodeWidth(event.value as string);
    }
    onMount(() => update(code.text));
</script>

<!-- the barcode is drawn on the left while it is edited: what is changed or removed is visible -->
<gridlayout columns="auto,*,auto" margin="0 16" rows="auto,auto" {...$$restProps}>
    <SvgView backgroundColor="white" borderRadius={11} height={56} item={{ svg }} margin="{__IOS__ ? 12 : 4} 12 0 0" padding="4" stretch="aspectFit" verticalAlignment="top" width={88} />
    <FormTextField col={1} {error} keyboardType={__IOS__ && rule.numeric ? 'number' : undefined} label={format} margin="0 0 8 0" onChange={onTextChange} text={code.text} />
    <CardEditDeleteButton col={2} on:tap={onRemove} />
    <FormTextField col={1} colSpan={2} keyboardType="number" label={lc('barcode_width_mm')} margin="0 0 8 0" onChange={onWidthChange} row={1} text={code.widthMm?.toString() ?? ''} />
</gridlayout>
