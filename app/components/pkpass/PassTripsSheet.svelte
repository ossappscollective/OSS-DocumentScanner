<script lang="ts">
    import { lc } from '~/helpers/locale';
    import PassTripRow from '~/components/pkpass/PassTripRow.svelte';
    import type { PassTrip } from '~/utils/passTrips';
    import { colors } from '~/variables';

    export let trips: PassTrip[];
    export let currentPage: number;
    export let nbPasses: number;

    $: ({ colorOnSurface, colorOnSurfaceVariant } = $colors);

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
                <PassTripRow {currentPage} onSelect={close} {trip} />
            {/each}
            {#if past.length}
                <label color={colorOnSurfaceVariant} fontSize={13} fontWeight="bold" margin="12 4 8 4" text={`${lc('past_passes')} · ${past.length} ${pastShown ? '▾' : '▸'}`} on:tap={() => (showPast = !showPast)} />
                {#if pastShown}
                    {#each past as trip (trip.key)}
                        <PassTripRow {currentPage} onSelect={close} past={true} {trip} />
                    {/each}
                {/if}
            {/if}
        </stacklayout>
    </scrollview>
</gesturerootview>
