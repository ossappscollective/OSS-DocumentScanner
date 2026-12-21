<script lang="ts">
    // the logo of a pass: made for the color of the pass, it sits on it when the pass is shown light
    export let src: string;
    export let logoBackground: string | undefined = undefined;
    export let col: number = undefined;
    export let decodeWidth: number = undefined;
    export let height: number = undefined;
    export let horizontalAlignment: 'left' | 'center' | 'right' | 'stretch' = undefined;
    export let margin: string | number = undefined;
    export let marginLeft: number = undefined;
    export let verticalAlignment: 'top' | 'center' | 'bottom' | 'stretch' = undefined;
    export let visibility: 'visible' | 'collapse' = undefined;
    export let width: number = undefined;

    const CHIP_PADDING = 4;
    const CHIP_DEFAULT_HEIGHT = 44;
</script>

{#if logoBackground}
    <gridlayout
        backgroundColor={logoBackground}
        borderRadius={6}
        col={col ?? 0}
        horizontalAlignment={horizontalAlignment ?? 'center'}
        margin={margin ?? 0}
        marginLeft={marginLeft ?? 0}
        padding={CHIP_PADDING}
        verticalAlignment={verticalAlignment ?? 'center'}
        visibility={visibility ?? 'visible'}>
        <image {decodeWidth} height={(height ?? CHIP_DEFAULT_HEIGHT) - 2 * CHIP_PADDING} {src} stretch="aspectFit" width={width ? width - 2 * CHIP_PADDING : undefined} />
    </gridlayout>
{:else}
    <image
        col={col ?? 0}
        {decodeWidth}
        {height}
        horizontalAlignment={horizontalAlignment ?? 'stretch'}
        margin={margin ?? 0}
        marginLeft={marginLeft ?? 0}
        {src}
        stretch="aspectFit"
        verticalAlignment={verticalAlignment ?? 'stretch'}
        visibility={visibility ?? 'visible'}
        {width} />
{/if}
