<script lang="ts">
    import { lc } from '~/helpers/locale';
    import { formatShortDate } from '~/utils/cardStatus';
    import type { PassTrip } from '~/utils/passTrips';
    import { colors } from '~/variables';

    export let trips: PassTrip[];
    export let currentPage: number;
    export let nbPasses: number;

    $: ({ colorOnSurface, colorOnSurfaceVariant, colorOutlineVariant, colorPrimary } = $colors);

    let rootView;
    let showPast = false;
    $: upcoming = trips.filter((trip) => !trip.isPast);
    $: past = trips.filter((trip) => trip.isPast);
    // everything over: nothing else to show
    $: pastShown = showPast || upcoming.length === 0;

    function close(pageIndex?: number) {
        rootView.nativeView.bindingContext.closeCallback(pageIndex);
    }
</script>

<gesturerootview bind:this={rootView} rows="auto,*">
    <label color={colorOnSurface} fontSize={20} fontWeight="bold" margin="12 20 8 20" text={`${nbPasses} ${lc('passes')} · ${trips.length} ${lc('trips')}`} />
    <scrollview row={1}>
        <stacklayout padding="0 16 24 16">
            {#each upcoming as trip (trip.key)}
                <gridlayout borderColor={trip.pageIndexes.includes(currentPage) ? colorPrimary : colorOutlineVariant} borderRadius={12} borderWidth={trip.pageIndexes.includes(currentPage) ? 2.5 : 1} margin="0 0 8 0" padding="8 12" rows="auto,auto,auto">
                    <label color={colorOnSurface} fontSize={16} fontWeight="bold" lineBreak="end" maxLines={1} text={trip.title} />
                    <label color={colorOnSurfaceVariant} fontSize={13} row={1} text={trip.start ? formatShortDate(trip.start) : ''} visibility={trip.start ? 'visible' : 'collapse'} />
                    <wraplayout row={2}>
                        {#each trip.pageIndexes as pageIndex, index (pageIndex)}
                            <label
                                backgroundColor={pageIndex === currentPage ? colorPrimary : 'transparent'}
                                borderColor={colorPrimary}
                                borderRadius={8}
                                borderWidth={1.5}
                                color={pageIndex === currentPage ? '#ffffff' : colorPrimary}
                                fontSize={14}
                                fontWeight="bold"
                                margin="6 8 0 0"
                                minWidth={48}
                                padding="6 12"
                                text={`${index + 1}`}
                                textAlignment="center"
                                on:tap={() => close(pageIndex)} />
                        {/each}
                    </wraplayout>
                </gridlayout>
            {/each}
            {#if past.length}
                <label color={colorOnSurfaceVariant} fontSize={13} fontWeight="bold" margin="12 4 8 4" text={`${lc('past_passes')} · ${past.length} ${showPast || upcoming.length === 0 ? '▾' : '▸'}`} on:tap={() => (showPast = !showPast)} />
                {#if pastShown}
                    {#each past as trip (trip.key)}
                        <gridlayout borderColor={colorOutlineVariant} borderRadius={12} borderWidth={1} margin="0 0 8 0" opacity={0.6} padding="8 12" rows="auto,auto,auto">
                            <label color={colorOnSurface} fontSize={15} lineBreak="end" maxLines={1} text={trip.title} />
                            <label color={colorOnSurfaceVariant} fontSize={13} row={1} text={trip.start ? formatShortDate(trip.start) : ''} visibility={trip.start ? 'visible' : 'collapse'} />
                            <wraplayout row={2}>
                                {#each trip.pageIndexes as pageIndex, index (pageIndex)}
                                    <label
                                        borderColor={colorOutlineVariant}
                                        borderRadius={8}
                                        borderWidth={1.5}
                                        color={colorOnSurface}
                                        fontSize={14}
                                        margin="6 8 0 0"
                                        minWidth={48}
                                        padding="6 12"
                                        text={`${index + 1}`}
                                        textAlignment="center"
                                        on:tap={() => close(pageIndex)} />
                                {/each}
                            </wraplayout>
                        </gridlayout>
                    {/each}
                {/if}
            {/if}
        </stacklayout>
    </scrollview>
</gesturerootview>
