<script lang="ts">
    import dayjs from 'dayjs';
    import { formatShortDate } from '~/utils/cardStatus';
    import { PASS_BROWSER_HEIGHT } from '~/utils/constants';
    import type { PassTrip } from '~/utils/passTrips';

    // the chips have a fixed width: the strip is scrolled to the current one without measuring anything
    const CHIP_WIDTH = 148;
    const CHIP_GAP = 8;
    const STRIP_PADDING = 12;

    /** the trips of the card, in the order of its pages */
    export let trips: PassTrip[];
    /** the index in the card of the pass shown */
    export let currentPage: number;
    export let nbPasses: number;
    export let foregroundColor: string;
    export let backgroundColor: string;
    export let onSelect: (pageIndex: number) => void;
    export let onShowAll: () => void;

    let scrollView;
    $: tripIndex = trips.findIndex((trip) => trip.pageIndexes.includes(currentPage));
    $: passengers = trips[tripIndex]?.pageIndexes ?? [];
    // no animation: it is slow on e-ink
    function scrollToTrip(index: number) {
        scrollView?.nativeView?.scrollToHorizontalOffset(Math.max(0, index * (CHIP_WIDTH + CHIP_GAP) - CHIP_WIDTH / 2), false);
    }
    $: scrollToTrip(tripIndex);
</script>

<!-- over the pass, which has its room under it -->
<stacklayout {backgroundColor} height={PASS_BROWSER_HEIGHT} {...$$restProps}>
    <scrollview bind:this={scrollView} height={78} orientation="horizontal" scrollBarIndicatorVisible={false} on:loaded={() => setTimeout(() => scrollToTrip(tripIndex), 50)}>
        <stacklayout orientation="horizontal" padding="6 {STRIP_PADDING} 6 {STRIP_PADDING}">
            {#each trips as trip, index (trip.key)}
                {@const selected = index === tripIndex}
                <gridlayout
                    backgroundColor={selected ? foregroundColor : 'transparent'}
                    borderColor={foregroundColor}
                    borderRadius={8}
                    borderWidth={1.5}
                    marginRight={CHIP_GAP}
                    opacity={trip.isPast && !selected ? 0.5 : 1}
                    padding="4 8"
                    rows="auto,auto,auto"
                    width={CHIP_WIDTH}
                    on:tap={() => onSelect(trip.pageIndexes[0])}>
                    <!-- the date and the time, then the origin and the destination each on a line -->
                    <label color={selected ? backgroundColor : foregroundColor} fontSize={12} fontWeight="bold" lineBreak="end" maxLines={1} text={trip.start ? `${formatShortDate(trip.start)} · ${dayjs(trip.start).format('LT')}` : trip.title} />
                    <label color={selected ? backgroundColor : foregroundColor} fontSize={11} lineBreak="end" maxLines={1} row={1} text={trip.from ?? (trip.start ? trip.title : '')} />
                    <label color={selected ? backgroundColor : foregroundColor} fontSize={11} lineBreak="end" maxLines={1} row={2} text={trip.to ? `→ ${trip.to}` : ''} />
                    <label color={selected ? backgroundColor : foregroundColor} fontSize={11} fontWeight="bold" horizontalAlignment="right" text={trip.pageIndexes.length > 1 ? `×${trip.pageIndexes.length}` : ''} />
                </gridlayout>
            {/each}
        </stacklayout>
    </scrollview>
    <gridlayout columns="*,auto" height={32} padding="0 {STRIP_PADDING} 0 {STRIP_PADDING}">
        <!-- the passengers of the trip -->
        <stacklayout orientation="horizontal" verticalAlignment="center">
            {#if passengers.length > 1}
                {#each passengers as pageIndex, index (pageIndex)}
                    <gridlayout height={32} width={32} on:tap={() => onSelect(pageIndex)}>
                        <absolutelayout
                            backgroundColor={pageIndex === currentPage ? foregroundColor : 'transparent'}
                            borderColor={foregroundColor}
                            borderRadius="50%"
                            borderWidth={1.5}
                            height={12}
                            horizontalAlignment="center"
                            verticalAlignment="center"
                            width={12} />
                    </gridlayout>
                {/each}
            {/if}
        </stacklayout>
        <label
            borderColor={foregroundColor}
            borderRadius={14}
            borderWidth={1.5}
            col={1}
            color={foregroundColor}
            fontSize={13}
            fontWeight="bold"
            padding="2 10"
            text={`${currentPage + 1} / ${nbPasses}`}
            verticalAlignment="center"
            on:tap={onShowAll} />
    </gridlayout>
</stacklayout>
