<script lang="ts">
    import { lc } from '@nativescript-community/l';
    import CardChip from '~/components/common/CardChip.svelte';
    import SvgView from '~/components/common/SVGView.svelte';
    import CardEditDeleteButton from '~/components/view/CardEditDeleteButton.svelte';
    import { qrcodeService } from '~/services/qrcode';
    import { appIcon } from '~/utils/appIcons';
    import type { BarcodeEncoding } from '~/utils/barcodeInput';
    import { colors, screenWidthDips } from '~/variables';

    $: ({ colorOnSurface, colorOnSurfaceVariant } = $colors);

    export let code: { original: any; text: string; format: string; widthMm?: number; encoding?: BarcodeEncoding };
    export let onEdit: () => void;
    export let onRemove: () => void;

    let svg: string;

    async function update(format: string, text: string, encoding: BarcodeEncoding) {
        try {
            svg = await qrcodeService.getQRCodeSVG({ ...code.original, format, text, encoding }, screenWidthDips, 'black');
        } catch (error) {
            svg = null;
        }
    }
    $: update(code.format, code.text, code.encoding);
</script>

<!-- the barcode is drawn on the left, its edit chip over it: everything is changed in the barcode editor -->
<gridlayout columns="auto,*,auto" margin="0 16 8 16" {...$$restProps} on:tap={onEdit}>
    <gridlayout height={72} width={112}>
        <gridlayout backgroundColor="white" borderRadius={11} padding="6">
            <SvgView item={{ svg }} stretch="aspectFit" />
        </gridlayout>
        <CardChip horizontalAlignment="left" icon={appIcon('edit')} margin="0 0 6 6" text={lc('edit')} verticalAlignment="bottom" />
    </gridlayout>
    <stacklayout col={1} margin="0 12" verticalAlignment="center">
        <label color={colorOnSurface} fontSize={17} lineBreak="end" maxLines={1} text={code.text} />
        <stacklayout margin="4 0 0 0" orientation="horizontal">
            <label color={colorOnSurfaceVariant} fontSize={13} text={code.format} verticalAlignment="center" />
            <CardChip marginLeft={8} text="{code.widthMm} mm" verticalAlignment="center" visibility={code.widthMm ? 'visible' : 'collapsed'} />
        </stacklayout>
    </stacklayout>
    <CardEditDeleteButton col={2} on:tap={onRemove} />
</gridlayout>
