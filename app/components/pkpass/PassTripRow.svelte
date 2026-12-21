<script lang="ts">
    import { formatShortDate } from '~/utils/cardStatus';
    import type { PassTrip } from '~/utils/passTrips';
    import { colors } from '~/variables';

    export let trip: PassTrip;
    export let currentPage: number;
    /** a trip which is over is quieter */
    export let past = false;
    export let onSelect: (pageIndex: number) => void;

    $: ({ colorOnSurface, colorOnSurfaceVariant, colorOutlineVariant, colorPrimary } = $colors);
    $: isCurrent = trip.pageIndexes.includes(currentPage);
</script>

<stacklayout
    borderColor={isCurrent && !past ? colorPrimary : colorOutlineVariant}
    borderRadius={12}
    borderWidth={isCurrent && !past ? 2.5 : 1}
    margin="0 0 8 0"
    opacity={past ? 0.6 : 1}
    padding="8 12">
    <label lineBreak="end" maxLines={3}>
        <span color={colorOnSurface} fontSize={past ? 15 : 16} fontWeight={past ? 'normal' : 'bold'} text={trip.title} />
        <span color={colorOnSurfaceVariant} fontSize={13} text={trip.start ? `\n${formatShortDate(trip.start)}` : ''} />
    </label>
    <!-- one button per passenger -->
    <wraplayout>
        {#each trip.pageIndexes as pageIndex, index (pageIndex)}
            {@const selected = pageIndex === currentPage && !past}
            <label
                backgroundColor={selected ? colorPrimary : 'transparent'}
                borderColor={past ? colorOutlineVariant : colorPrimary}
                borderRadius={8}
                borderWidth={1.5}
                color={selected ? '#ffffff' : past ? colorOnSurface : colorPrimary}
                fontSize={14}
                fontWeight={past ? 'normal' : 'bold'}
                margin="6 8 0 0"
                minWidth={48}
                padding="6 12"
                text={`${index + 1}`}
                textAlignment="center"
                on:tap={() => onSelect(pageIndex)} />
        {/each}
    </wraplayout>
</stacklayout>
