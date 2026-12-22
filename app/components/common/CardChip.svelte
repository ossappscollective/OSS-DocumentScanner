<script lang="ts">
    import CardIcon from '~/components/common/CardIcon.svelte';
    import { getChipWash } from '~/utils/cardColors';
    import { colors } from '~/variables';

    export let text: string = null;
    export let icon: string = null;
    export let fontWeight: any = '600';
    export let maxLines = 1;
    export let tint: string = null;
    /** the exact fill of a tinted chip, as is (a semi-transparent color over a photo) */
    export let fill: string = null;
    let { colorOnPrimaryContainer, colorOnSurface } = $colors;
    $: ({ colorOnPrimaryContainer, colorOnSurface } = $colors);
    $: color = __IOS__ ? colorOnSurface : colorOnPrimaryContainer;
    $: tinted = tint ? { backgroundColor: fill ?? getChipWash(tint), color: tint } : null;
</script>

{#if tint}
    <!-- as big as the cardChip surface below, with the fill and text color given -->
    <gridlayout backgroundColor={tinted.backgroundColor} borderRadius={11} columns="auto,auto" height={22} minWidth={22} padding={text ? '0 8' : '0 5'} verticalAlignment="middle" {...$$restProps}>
        <CardIcon color={tinted.color} horizontalAlignment="center" marginRight={text && icon ? 4 : 0} size={12} src={icon} verticalAlignment="center" visibility={icon ? 'visible' : 'collapsed'} />
        <label col={1} color={tinted.color} fontSize={11} {fontWeight} lineBreak="end" maxLines={1} {text} verticalAlignment="center" visibility={text ? 'visible' : 'collapsed'} />
    </gridlayout>
{:else}
    <!-- glass on iOS, tonal on Android (see the cardChip class): legible on any image -->
    <uisurface class="cardChip" class:cardChipWrap={maxLines > 1} android:variant="clear" {...$$restProps}>
        <stacklayout minWidth={22} orientation="horizontal" padding={text ? (maxLines > 1 ? '4 8' : '0 8') : '0 5'}>
            <CardIcon {color} horizontalAlignment="center" marginRight={text && icon ? 4 : 0} size={12} src={icon} verticalAlignment="center" visibility={icon ? 'visible' : 'collapsed'} />
            <label {color} fontSize={11} {fontWeight} lineBreak="end" {maxLines} {text} verticalAlignment="center" visibility={text ? 'visible' : 'collapsed'} />
        </stacklayout>
    </uisurface>
{/if}
