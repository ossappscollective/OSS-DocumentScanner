<script lang="ts">
    import PassLogo from '~/components/pkpass/PassLogo.svelte';
    import PKPassFieldLabel from '~/components/pkpass/PKPassFieldLabel.svelte';
    import CardStatusChips from '~/components/common/CardStatusChips.svelte';
    import { lang } from '~/helpers/locale';
    import { PKPass, PKPassStyle, PKPassType } from '~/models/PKPass';
    import { type PKPassStatusLayout, getFieldTextAlignment, getPKPassColors, getPKPassStatus, getTransitIcon } from '~/utils/pkpass';
    import { getSharedValueSize } from '~/utils/fieldFit';
    import { colors, lightPasses } from '~/variables';
    import { Item } from '~/components/list/MainList.svelte';

    const FIELD_LINE_HEIGHT = 15;
    const stars = (count: number) => Array(count).fill('*').join(',');

    export let item: Item = null;
    export let pkpass: PKPass;
    export let itemWidth: number;
    export let layout: Exclude<PKPassStatusLayout, 'list'> = 'full';

    $: ({ colorSurface } = $colors);

    $: passData = pkpass?.passData;
    $: ({ backgroundColor, foregroundColor, labelColor, logoBackground } = getPKPassColors(passData, colorSurface, $lightPasses));
    // Apple PKPass image specifications - prefer @2x for quality
    $: logoImage = pkpass?.images?.logo2x || pkpass?.images?.logo; // Max 160x50 points
    $: iconImage = pkpass?.images?.icon2x || pkpass?.images?.icon; // 29x29 points
    $: thumbnailImage = pkpass?.images?.thumbnail2x || pkpass?.images?.thumbnail; // 90x90 points
    $: stripImage = pkpass?.images?.strip2x || pkpass?.images?.strip; // Variable dimensions
    $: structure = pkpass.getPassStructure();
    $: primaryFields = structure?.primaryFields || [];
    $: headerFields = structure?.headerFields || [];
    $: secondaryFields = structure?.secondaryFields || [];
    $: auxiliaryFields = structure?.auxiliaryFields || [];
    $: status = getPKPassStatus(pkpass, lang, layout);
    $: transitIcon = getTransitIcon(structure?.transitType);
    $: withTransitionIcon = transitIcon && primaryFields.length === 2;
    // the origin and the destination share the size the longest one needs: a column is the half of what the transit icon leaves
    $: transitValueSize = getSharedValueSize(
        primaryFields.map((field) => getFieldValue(field)),
        (itemWidth - 24 * scaleFactor - 62 * scaleFactor) / 2,
        28 * scaleFactor
    );

    // Get organization name
    $: orgName = passData?.organizationName || getLocalizedText(passData?.logoText) || item?.doc?.name || '';

    // Calculate scale factor based on card width (credit card aspect ratio ~1.586:1)
    $: scaleFactor = itemWidth / 320; // Base width 320px

    // Get formatted field value
    function getFieldValue(field: any): string {
        return pkpass.formatFieldValue(field, lang);
    }

    // Get formatted field label
    function getFieldLabel(field: any): string {
        if (!field) return null;
        return pkpass.getLocalizedFieldLabel(field, lang).toUpperCase() + '\n';
    }

    function getLocalizedText(text: string): string {
        return text ? pkpass.getLocalizedValue(text, lang) : text;
    }
</script>

<!-- Credit card sized layout with scalable content -->
<gridlayout {backgroundColor} borderRadius={12 * scaleFactor} {...$$restProps}>
    {#if stripImage && pkpass?.passType === PKPassType.ESpass}
        <image noRatioEnforce={true} opacity={0.3} rowSpan={4} src={stripImage} stretch="aspectFill" width="100%" />
    {/if}
    <!-- Strip or thumbnail banner at top if available -->
    {#if pkpass?.passType === PKPassType.PKPass}
        <image colSpan={3} height={60 * scaleFactor} row={0} src={stripImage || thumbnailImage} stretch="aspectFill" visibility={stripImage || thumbnailImage ? 'visible' : 'collapse'} />
    {/if}

    <!-- Content container with proper padding -->
    <gridlayout padding={12 * scaleFactor} rows={`auto,${pkpass?.getPassStyle() === PKPassStyle.BoardingPass ? '*' : 'auto'},auto,auto`}>
        <!-- Top row: the important header fields at the left, the logo at the right: the status chips of the list are at the top right, over the logo and not over the data -->
        <gridlayout columns="auto,*,auto" marginBottom={5 * scaleFactor} row={0}>
            <!-- Left: Important data (header fields like gate, seat, date) -->
            <gridlayout col={0} columns={stars(headerFields.length)} marginBottom={10 * scaleFactor} visibility={headerFields.length > 0 ? 'visible' : 'collapsed'}>
                {#each headerFields as field, index (index)}
                    <PKPassFieldLabel
                        col={index}
                        keepLabelSpace={true}
                        label={getFieldLabel(field)}
                        {labelColor}
                        labelSize={10 * scaleFactor}
                        lineHeight={FIELD_LINE_HEIGHT * scaleFactor}
                        paddingRight={index !== headerFields.length - 1 ? 12 * scaleFactor : 0}
                        scaleWithFont={false}
                        textAlignment={getFieldTextAlignment(field, 'left')}
                        value={getFieldValue(field)}
                        valueColor={foregroundColor}
                        valueSize={13 * scaleFactor}
                        valueWeight="500" />
                {/each}
            </gridlayout>

            <!-- Right: Logo (max 80px scaled) or Icon (20px scaled) + Name -->
            <stacklayout col={2} orientation="horizontal" verticalAlignment="top">
                <!-- Logo takes priority (Apple spec: max 160x50, scaled to 80px width max for card) -->
                <!-- Icon (Apple spec: 29x29, scaled to ~20px for card) + Name -->
                <PassLogo
                    height={(logoImage ? 40 : 20) * scaleFactor}
                    {logoBackground}
                    marginLeft={(logoImage ? 8 : 6) * scaleFactor}
                    src={logoImage || iconImage}
                    verticalAlignment="center"
                    visibility={logoImage || iconImage ? 'visible' : 'collapse'}
                    width={(logoImage ? 80 : 20) * scaleFactor} />
                <label
                    color={foregroundColor}
                    fontSize={14 * scaleFactor}
                    fontWeight="bold"
                    maxLines={1}
                    text={orgName}
                    textAlignment="right"
                    verticalAlignment="center"
                    visibility={!logoImage ? 'visible' : 'collapse'}
                    width={120 * scaleFactor} />
            </stacklayout>
        </gridlayout>

        <!-- Middle row: Primary fields + Transit icon (for boarding passes) -->
        <gridlayout colSpan={3} columns={withTransitionIcon ? '*,auto,*' : '*'} row={1} verticalAlignment="center">
            <!-- Departure -->
            <PKPassFieldLabel
                col={0}
                horizontalAlignment="left"
                keepLabelSpace={true}
                label={getFieldLabel(primaryFields[0])}
                {labelColor}
                labelSize={10 * scaleFactor}
                lineHeight={FIELD_LINE_HEIGHT * scaleFactor}
                scaleWithFont={false}
                value={getFieldValue(primaryFields[0])}
                valueColor={foregroundColor}
                valueSize={transitValueSize}
                valueWeight="bold"
                verticalAlignment="center"
                visibility={withTransitionIcon ? 'visible' : 'collapsed'} />

            <!-- Transit Icon -->
            <label
                class="mdi"
                col={1}
                color={labelColor}
                fontSize={32 * scaleFactor}
                horizontalAlignment="center"
                marginLeft={16 * scaleFactor}
                marginRight={16 * scaleFactor}
                text={transitIcon}
                verticalAlignment="center"
                visibility={withTransitionIcon ? 'visible' : 'collapsed'} />

            <!-- Arrival -->
            <PKPassFieldLabel
                col={2}
                horizontalAlignment="right"
                keepLabelSpace={true}
                label={getFieldLabel(primaryFields[1])}
                {labelColor}
                labelSize={10 * scaleFactor}
                lineHeight={FIELD_LINE_HEIGHT * scaleFactor}
                scaleWithFont={false}
                textAlignment="right"
                value={getFieldValue(primaryFields[1])}
                valueColor={foregroundColor}
                valueSize={transitValueSize}
                valueWeight="bold"
                verticalAlignment="center"
                visibility={withTransitionIcon ? 'visible' : 'collapsed'} />
            <!-- Standard layout for primary fields -->
            <gridlayout columns={stars(primaryFields.length)} visibility={!withTransitionIcon && primaryFields.length > 0 ? 'visible' : 'collapsed'}>
                {#each primaryFields as field, index (index)}
                    <PKPassFieldLabel
                        col={index}
                        keepLabelSpace={true}
                        label={getFieldLabel(field)}
                        {labelColor}
                        labelSize={10 * scaleFactor}
                        lineHeight={FIELD_LINE_HEIGHT * scaleFactor}
                        marginTop={4 * scaleFactor}
                        padding={index !== 0 && index !== primaryFields.length - 1 ? '0 10 0 10' : 0}
                        scaleWithFont={false}
                        value={getFieldValue(field)}
                        valueColor={foregroundColor}
                        valueSize={24 * scaleFactor}
                        valueWeight="bold" />
                {/each}
            </gridlayout>
        </gridlayout>

        <!-- Bottom row: Secondary and auxiliary fields -->
        {#each [secondaryFields, auxiliaryFields] as fields, offset}
            <gridlayout colSpan={3} columns={stars(fields.length)} row={2 + offset} visibility={fields.length > 0 ? 'visible' : 'collapsed'}>
                {#each fields as field, index (index)}
                    <PKPassFieldLabel
                        col={index}
                        label={getFieldLabel(field)}
                        {labelColor}
                        labelSize={9 * scaleFactor}
                        labelWeight="400"
                        lineHeight={FIELD_LINE_HEIGHT * scaleFactor}
                        padding={index !== 0 && index !== fields.length - 1 ? '0 10 0 10' : 0}
                        scaleWithFont={false}
                        value={getFieldValue(field)}
                        valueColor={foregroundColor}
                        valueSize={11 * scaleFactor}
                        valueWeight="600" />
                {/each}
            </gridlayout>
        {/each}
    </gridlayout>
    <!-- like the other cards: the chips at the top right -->
    <CardStatusChips horizontalAlignment="right" margin={8} reversed {status} verticalAlignment="top" />
</gridlayout>
