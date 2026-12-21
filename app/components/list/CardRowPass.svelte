<script lang="ts">
    import { Utils } from '@akylas/nativescript';
    import { Item } from '~/components/list/MainList.svelte';
    import PassLogo from '~/components/pkpass/PassLogo.svelte';
    import { getCurrentPassPage, getPKPassColors } from '~/utils/pkpass';
    import { lightPasses } from '~/variables';

    export let item: Item;

    $: pass = getCurrentPassPage(item.doc.pages)?.pkpass;
    $: images = pass?.images;
    $: logoBackground = pass?.passData?.backgroundColor ? getPKPassColors(pass.passData, '#ffffff', $lightPasses).logoBackground : undefined;
    $: logo = images?.logo2x || images?.logo || images?.icon2x || images?.icon;
</script>

<PassLogo decodeWidth={Utils.layout.toDevicePixels(96)} {logoBackground} margin="8 10" src={logo} />
