<script lang="ts">
    import { fontScale } from '~/variables';

    // a long value shrinks down to this part of its size, on up to 2 lines, and breaks between words rather than inside one
    const MIN_VALUE_SCALE = 0.5;
    const VALUE_MAX_LINES = 2;

    /** the label of the field, already rendered: none without a label */
    export let label: string = null;
    export let value: string;
    export let labelColor: string;
    export let valueColor: string;
    export let labelSize: number;
    export let valueSize: number;
    export let valueWeight = 'normal';
    export let labelWeight = '500';
    export let lineHeight = 16;
    export let textAlignment: 'left' | 'center' | 'right' | 'initial' = 'left';
    /** the size follows the font scale of the system: not for a card sized by its width */
    export let scaleWithFont = true;
    /** a field without label keeps the room of the label, to stay aligned with the fields next to it */
    export let keepLabelSpace = false;

    $: sizeScale = scaleWithFont ? $fontScale : 1;
    $: maxValueSize = valueSize * sizeScale;
</script>

<stacklayout {...$$restProps}>
    {#if label || keepLabelSpace}
        <label color={labelColor} fontSize={labelSize * sizeScale} fontWeight={labelWeight} {lineHeight} text={label?.trim() || ' '} {textAlignment} visibility={label ? 'visible' : 'hidden'} />
    {/if}
    <label
        autoFontSize={true}
        color={valueColor}
        fontSize={maxValueSize}
        fontWeight={valueWeight}
        lineBreak="end"
        maxFontSize={maxValueSize}
        maxLines={VALUE_MAX_LINES}
        minFontSize={maxValueSize * MIN_VALUE_SCALE}
        selectable={true}
        text={value}
        {textAlignment} />
</stacklayout>
