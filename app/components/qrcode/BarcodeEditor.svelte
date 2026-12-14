<script context="module" lang="ts">
    import { lc } from '@nativescript-community/l';
    import { Template } from '@nativescript-community/svelte-native/components';
    import { NativeViewElementNode } from '@nativescript-community/svelte-native/dom';
    import { TextField } from '@nativescript-community/ui-textfield';
    import { showMenu } from '@nativescript-community/ui-menu';
    import { type EventData, type GridLayout, type PropertyChangeData, View } from '@nativescript/core';
    import { showError } from '@shared/utils/showError';
    import FormTextField from '~/components/common/FormTextField.svelte';
    import SheetHeader from '~/components/common/SheetHeader.svelte';
    import SvgView from '~/components/common/SVGView.svelte';
    import { BARCODE_FORMATS, getBarcodeFallbackString, qrcodeService } from '~/services/qrcode';
    import { appIcon } from '~/utils/appIcons';
    import { BARCODE_ENCODINGS, type BarcodeEncoding, getBarcodeInputRule, sanitizeBarcodeInput, sanitizeBarcodeWidth } from '~/utils/barcodeInput';
    import { colors, screenWidthDips } from '~/variables';

    const FORMATS = Object.values(BARCODE_FORMATS);
    const INVALID_COLOR = '#aaaaaa';

    // the format which cannot encode the value draws its example in grey
    async function drawBarcode(format: string, text: string, encoding: BarcodeEncoding) {
        try {
            return await qrcodeService.getQRCodeSVG({ format, text, encoding }, screenWidthDips, 'black', { fallbackText: getBarcodeFallbackString(format), fallbackColor: INVALID_COLOR });
        } catch (error) {
            console.error(format, text, error);
            return null;
        }
    }
</script>

<script lang="ts">
    let { colorOnSurface, colorOutlineVariant, colorPrimary } = $colors;
    $: ({ colorOnSurface, colorOutlineVariant, colorPrimary } = $colors);

    export let format: string = BARCODE_FORMATS.QR_CODE;
    export let text: string = '';
    export let widthMm: number;
    /** automatic when undefined */
    export let encoding: BarcodeEncoding = undefined;
    /** the editor is shown inside another sheet instead of its own: called with the result (undefined when cancelled) */
    export let onClose: (result?: { format: string; text: string; widthMm?: number; encoding?: BarcodeEncoding }) => void;

    let currentFormat = format;
    let currentText = text ?? '';
    let currentWidthMm = widthMm;
    let currentEncoding = encoding;
    // not bound to the width: the clamped value must not rewrite what is being typed
    const initialWidth = widthMm?.toString() ?? '';
    let rootView: NativeViewElementNode<GridLayout>;

    // all the formats are drawn before the list changes, so that a recycled cell never shows another format while its own is computed
    let svgs: Record<string, string> = {};
    let drawing = 0;
    async function drawAll(textToDraw: string, encodingToDraw: BarcodeEncoding) {
        const current = ++drawing;
        const drawn = await Promise.all(FORMATS.map(async (item) => [item, await drawBarcode(item, textToDraw, encodingToDraw)] as const));
        if (current === drawing) {
            svgs = Object.fromEntries(drawn);
        }
    }
    $: drawAll(currentText, currentEncoding);
    $: items = FORMATS.map((item) => ({ format: item, svg: svgs[item], selected: item === currentFormat }));
    $: valid = !!currentText.length && !!svgs[currentFormat]?.length && !svgs[currentFormat].includes(INVALID_COLOR);

    function onTextChange(event: PropertyChangeData) {
        const value = event.value as string;
        currentText = sanitizeBarcodeInput(currentFormat, value);
        if (currentText !== value && event.object instanceof TextField) {
            event.object.text = currentText;
        }
    }
    function onWidthChange(event: PropertyChangeData) {
        currentWidthMm = sanitizeBarcodeWidth(event.value as string);
    }
    async function showEncodings(anchor: View) {
        try {
            await showMenu({
                anchor,
                items: [undefined, ...BARCODE_ENCODINGS].map((item) => ({ title: item ?? lc('auto'), onSelect: () => (currentEncoding = item) }))
            });
        } catch (error) {
            showError(error);
        }
    }
    function onEncodingTap(event: EventData) {
        if (event.object instanceof View) {
            showEncodings(event.object);
        }
    }
    function selectFormat(newFormat: string) {
        currentFormat = newFormat;
        currentText = sanitizeBarcodeInput(newFormat, currentText);
        // the tap on a format takes the focus: the cursor stays in the text, which may need the new format rules
        setTimeout(() => rootView?.nativeView?.getViewById<TextField>('barcodeText')?.requestFocus(), 50);
    }
    function close(result?: { format: string; text: string; widthMm?: number; encoding?: BarcodeEncoding }) {
        if (onClose) {
            onClose(result);
        } else {
            rootView.nativeView.bindingContext.closeCallback(result);
        }
    }
</script>

<gesturerootview bind:this={rootView} rows="auto,auto,*" {...$$restProps}>
    <SheetHeader doneEnabled={valid} doneText={lc('save')} onCancel={() => close()} onDone={() => close({ format: currentFormat, text: currentText, widthMm: currentWidthMm, encoding: currentEncoding })} title={lc('barcode')} />
    <!-- the barcode is drawn while typing: the list of formats is hidden by the keyboard -->
    <gridlayout columns="auto,*" padding="0 16" row={1} rows="auto,auto,auto">
        <gridlayout backgroundColor="white" borderRadius={11} height={56} margin="{__IOS__ ? 12 : 4} 12 0 0" padding="4" verticalAlignment="top" width={88}>
            <SvgView item={{ svg: svgs[currentFormat] }} stretch="aspectFit" />
        </gridlayout>
        <FormTextField col={1} keyboardType="number" label={lc('barcode_width_mm')} margin="0 0 8 0" onChange={onWidthChange} text={initialWidth} />
        <FormTextField
            id="barcodeText"
            colSpan={2}
            keyboardType={getBarcodeInputRule(currentFormat).numeric ? 'number' : undefined}
            label={currentFormat}
            margin="0 0 8 0"
            onChange={onTextChange}
            row={1}
            text={currentText} />
        <FormTextField
            colSpan={2}
            editable={false}
            label={lc('barcode_encoding')}
            margin="0 0 8 0"
            onTap={onEncodingTap}
            onTrailingTap={showEncodings}
            row={2}
            text={currentEncoding ?? lc('auto')}
            trailingIcon={appIcon('chevron_down')} />
    </gridlayout>
    <collectionview colWidth="50%" {items} paddingBottom={16} row={2} rowHeight={120}>
        <Template let:item>
            <gridlayout
                borderColor={item.selected ? colorPrimary : colorOutlineVariant}
                borderRadius={16}
                borderWidth={item.selected ? 3 : 1}
                margin="4 8"
                rows="*,auto"
                on:tap={() => selectFormat(item.format)}>
                <gridlayout backgroundColor="white" borderRadius={13} padding="10">
                    <SvgView {item} stretch="aspectFit" />
                </gridlayout>
                <label color={colorOnSurface} fontSize={14} fontWeight="bold" margin="4 0" row={1} text={item.format} textAlignment="center" />
            </gridlayout>
        </Template>
    </collectionview>
</gesturerootview>
