<script lang="ts">
    import { Color } from '@nativescript/core';
    import { PKPass, PKPassField, PKPassStyle, PKPassType } from '~/models/PKPass';
    import { colors, fontScale, isLandscape, lightPasses, screenWidthDips, windowInset } from '~/variables';
    import { qrcodeService } from '~/services/qrcode';
    import { getSharedValueSize } from '~/utils/fieldFit';
    import { getBarcodeSVG, getFieldTextAlignment, getPKPassColors, getTransitIcon } from '~/utils/pkpass';
    import { lang, lc } from '~/helpers/locale';
    import { isEInk } from '@shared/helpers/theme';
    import { showError } from '@shared/utils/showError';
    import { OCRDocument } from '~/models/OCRDocument';
    import { openLink } from '~/utils/ui';
    import PassLogo from '~/components/pkpass/PassLogo.svelte';
    import PKPassFieldLabel from '~/components/pkpass/PKPassFieldLabel.svelte';
    import PKPassHeaderFields from '~/components/pkpass/PKPassHeaderFields.svelte';

    const FIELD_LINE_HEIGHT = 16;
    // landscape: the barcode has the room left by the fields, not half of the width
    const BARCODE_LANDSCAPE_WIDTH = 180;
    const stars = (count: number) => Array(count).fill('*').join(',');

    export let pkpass: PKPass;
    export let document: OCRDocument;
    export let includeBackFields = true;
    /** fills the page instead of being a card over it */
    export let fullscreen = false;
    /** room for the toolbar over the bottom of the page */
    export let bottomPadding = 0;
    /** room for what is over the top of the page */
    export let topPadding = 0;
    export let barcodeSvg: string = null;
    /** the logo and the name of the organization: not when the bar of the page has them */
    export let showLogo = true;

    $: ({ colorOnSurface, colorSurface, colorSurfaceContainerHigh } = $colors);

    const passData = pkpass.passData;
    const passStyle = pkpass.getPassStyle();
    const passType = pkpass.passType;
    const structure = pkpass.getPassStructure();
    const primaryBarcode = pkpass.getPrimaryBarcode();
    const transitType = structure?.transitType;
    const transitIcon = getTransitIcon(transitType);
    const headerFieldsCount = structure?.headerFields?.length ?? 0;
    const secondaryFieldsCount = structure?.secondaryFields?.length ?? 0;
    const primaryFieldsCount = structure?.primaryFields?.length ?? 0;
    const auxiliaryFieldsCount = structure?.auxiliaryFields?.length ?? 0;

    // the origin and the destination share the size the longest one needs: one column is the half of what the transit icon leaves
    $: fieldsWidth = $isLandscape ? screenWidthDips - BARCODE_LANDSCAPE_WIDTH - 48 : screenWidthDips - 32;
    $: transitValueSize = getSharedValueSize(
        (structure?.primaryFields ?? []).map((field) => pkpass.formatFieldValue(field, lang)),
        (fieldsWidth - (50 * $fontScale + 32)) / 2 / $fontScale,
        32
    );
    $: ({ backgroundColor, foregroundColor, labelColor, logoBackground } = getPKPassColors(passData, colorSurface, $lightPasses));
    // Apple PKPass image specifications - prefer @2x for quality
    const logoImage = pkpass?.images?.logo2x || pkpass?.images?.logo; // Max 160x50 points
    const iconImage = pkpass?.images?.icon2x || pkpass?.images?.icon; // 29x29 points
    const stripImage = pkpass?.images?.strip2x || pkpass?.images?.strip; // Variable by device/type
    const backgroundImage = pkpass?.images?.background2x || pkpass?.images?.background; // 180x220 points
    const footerImage = pkpass?.images?.footer2x || pkpass?.images?.footer; // 286x15 points
    const orgName = passData?.organizationName || getLocalizedText(passData?.logoText) || '';

    $: {
        if (primaryBarcode && foregroundColor) {
            updateBarcode();
        }
    }

    async function updateBarcode() {
        if (!barcodeSvg) {
            barcodeSvg = await getBarcodeSVG({ barcode: primaryBarcode, foregroundColor });
        }
    }

    function renderFieldValue(field: PKPassField): string {
        const value = pkpass.formatFieldValue(field, lang);
        return value;
    }

    function renderFieldLabel(field: PKPassField): string {
        if (!field) return null;
        return pkpass.getLocalizedFieldLabel(field, lang).toUpperCase() + '\n';
    }

    function getLocalizedText(text: string): string {
        return text ? pkpass.getLocalizedValue(text, lang) : text;
    }
    async function onQRCodeTap() {
        try {
            await qrcodeService.showQRCode([{ pkpass } as any], document, 0);
        } catch (error) {
            showError(error);
        }
    }
    function onLinkTap({ link }) {
        openLink(link);
    }
</script>

<gridlayout
    {backgroundColor}
    borderRadius={fullscreen ? 0 : 8}
    elevation={fullscreen || isEInk ? 0 : 2}
    margin={fullscreen ? 0 : 16}
    marginBottom={fullscreen ? 0 : $windowInset.bottom + 16}
    rows="auto,auto,*,auto"
    {...$$restProps}>
    {#if backgroundImage && passStyle === PKPassStyle.EventTicket}
        <image height="100%" opacity="0.3" rowSpan={4} src={backgroundImage} stretch="aspectFill" />
    {/if}
    {#if stripImage && passType === PKPassType.ESpass}
        <image noRatioEnforce={true} opacity={0.3} rowSpan={4} src={stripImage} stretch="aspectFill" width="100%" />
    {/if}
    <stacklayout padding="16" row={0} visibility={showLogo ? 'visible' : 'collapsed'}>
        <gridlayout columns="auto,*,auto,auto">
            <!-- Logo (max 160x50 points per Apple spec) -->
            {#if logoImage}
                <PassLogo col={0} height={50} {logoBackground} src={logoImage} verticalAlignment="top" />
            {:else if !iconImage}
                <!-- Just name if no icon or logo -->
                <label col={0} color={foregroundColor} fontSize={14 * $fontScale} fontWeight="bold" maxLines={1} selectable={true} text={orgName} verticalAlignment="center" />
            {:else}
                <!-- Name next to icon -->
                <PassLogo col={0} height={50} {logoBackground} src={iconImage} verticalAlignment="top" />
                <label
                    col={1}
                    color={foregroundColor}
                    fontSize={16 * $fontScale}
                    fontWeight="bold"
                    horizontalAlignment="left"
                    maxLines={1}
                    paddingLeft={10 * $fontScale}
                    selectable={true}
                    text={orgName}
                    verticalAlignment="center"
                    width={120} />
            {/if}

            <!-- Header fields -->
            {#if headerFieldsCount > 0}
                <PKPassHeaderFields col={2} fields={structure.headerFields} {foregroundColor} {labelColor} marginBottom={16} {pkpass} />
            {/if}
        </gridlayout>

        <label
            color={labelColor}
            fontSize={14 * $fontScale}
            marginTop={4}
            selectable={true}
            text={passData.organizationName}
            textAlignment="center"
            visibility={passData.logoText !== passData.organizationName ? 'visible' : 'collapsed'} />
    </stacklayout>

    <!-- Main content -->
    <scrollview row={2}>
        <!-- landscape: the fields on the left, the barcode on the right -->
        <gridlayout columns={$isLandscape ? '*,auto' : '*'} padding="{16 + topPadding} 16 {16 + bottomPadding} 16" rows="auto,auto,auto,auto,auto,auto,auto,auto,auto,auto">
            <!-- the header fields have no top bar when the logo is elsewhere -->
            {#if !showLogo && headerFieldsCount > 0}
                <PKPassHeaderFields fields={structure.headerFields} {foregroundColor} {labelColor} marginBottom={16} {pkpass} row={0} />
            {/if}
            <!-- Primary fields -->
            {#if primaryFieldsCount > 0}
                <!-- Strip image behind primary fields (variable dimensions per Apple spec) -->

                {#if passStyle === PKPassStyle.BoardingPass && transitIcon && primaryFieldsCount === 2}
                    <!-- Boarding pass with transit icon between two primary fields -->
                    <gridlayout columns="*,auto,*" marginBottom={16} row={1}>
                        <!-- Left primary field (departure) -->
                        <PKPassFieldLabel
                            col={0}
                            label={structure.primaryFields[0].label ? renderFieldLabel(structure.primaryFields[0]) : null}
                            {labelColor}
                            labelSize={12}
                            textAlignment="left"
                            value={renderFieldValue(structure.primaryFields[0])}
                            valueColor={foregroundColor}
                            valueSize={transitValueSize}
                            valueWeight="bold" />

                        <!-- Transit icon in center -->
                        <label
                            class="mdi"
                            col={1}
                            color={labelColor}
                            fontSize={50 * $fontScale}
                            marginLeft={16}
                            marginRight={16}
                            text={transitIcon}
                            textAlignment="center"
                            verticalAlignment="center" />

                        <!-- Right primary field (arrival) -->
                        <PKPassFieldLabel
                            col={2}
                            label={structure.primaryFields[1].label ? renderFieldLabel(structure.primaryFields[1]) : null}
                            {labelColor}
                            labelSize={12}
                            textAlignment="right"
                            value={renderFieldValue(structure.primaryFields[1])}
                            valueColor={foregroundColor}
                            valueSize={transitValueSize}
                            valueWeight="bold" />
                    </gridlayout>
                {:else}
                    <!-- Default primary fields layout (no transit icon or different field count) -->
                    <gridlayout columns={stars(primaryFieldsCount)} marginBottom={16} row={1}>
                        {#if stripImage && passType === PKPassType.PKPass}
                            <image colSpan={primaryFieldsCount} noRatioEnforce={true} opacity={0.5} src={stripImage} stretch="aspectFill" width="100%" />
                        {/if}
                        {#each structure.primaryFields as field, index}
                            <PKPassFieldLabel
                                col={index}
                                label={field.label ? renderFieldLabel(field) : null}
                                {labelColor}
                                labelSize={12}
                                marginBottom="16"
                                textAlignment={getFieldTextAlignment(field)}
                                value={renderFieldValue(field)}
                                valueColor={foregroundColor}
                                valueSize={32}
                                valueWeight="bold" />
                        {/each}
                    </gridlayout>
                {/if}
            {/if}

            <!-- Secondary fields -->
            {#if secondaryFieldsCount > 0}
                <gridlayout columns={stars(secondaryFieldsCount)} marginTop={16} row={2}>
                    {#each structure.secondaryFields as field, index}
                        <PKPassFieldLabel
                            col={index}
                            label={field.label ? renderFieldLabel(field) : null}
                            {labelColor}
                            labelSize={11}
                            padding={index !== 0 && index !== secondaryFieldsCount - 1 ? '0 10 0 10' : 0}
                            textAlignment={getFieldTextAlignment(field)}
                            value={renderFieldValue(field)}
                            valueColor={foregroundColor}
                            valueSize={18} />
                    {/each}
                </gridlayout>
            {/if}

            <!-- Auxiliary fields -->
            {#if auxiliaryFieldsCount > 0}
                <gridlayout columns={stars(auxiliaryFieldsCount)} marginTop={16} row={3}>
                    {#each structure.auxiliaryFields as field, index}
                        <PKPassFieldLabel
                            col={index}
                            label={field.label ? renderFieldLabel(field) : null}
                            {labelColor}
                            labelSize={10}
                            padding={index !== 0 && index !== auxiliaryFieldsCount - 1 ? '0 10 0 10' : 0}
                            textAlignment={getFieldTextAlignment(field)}
                            value={renderFieldValue(field)}
                            valueColor={foregroundColor}
                            valueSize={14} />
                    {/each}
                </gridlayout>
            {/if}

            <!-- Footer image if available (286x15 points per Apple spec) -->
            {#if footerImage && passType === PKPassType.PKPass}
                <image height={15} margin={8} row={4} src={footerImage} stretch="aspectFill" width="100%" />
            {/if}

            <!-- Barcode -->
            {#if barcodeSvg}
                <stacklayout
                    backgroundColor={foregroundColor && new Color(foregroundColor).getBrightness() < 145 ? '#ffffff' : 'transparent'}
                    borderRadius={4}
                    col={$isLandscape ? 1 : 0}
                    horizontalAlignment="center"
                    marginLeft={$isLandscape ? 24 : 0}
                    marginTop={$isLandscape ? 0 : 24}
                    padding={8}
                    row={$isLandscape ? 0 : 5}
                    rowSpan={$isLandscape ? 5 : 1}
                    verticalAlignment={$isLandscape ? 'top' : 'stretch'}
                    on:tap={onQRCodeTap}>
                    <svgview src={barcodeSvg} stretch="aspectFit" width={$isLandscape ? BARCODE_LANDSCAPE_WIDTH : '50%'} />
                    {#if primaryBarcode?.altText}
                        <label color={foregroundColor} fontSize="12" marginTop="8" selectable={true} text={primaryBarcode.altText} textAlignment="center" />
                    {/if}
                </stacklayout>
            {/if}

            <!-- Footer image if available (286x15 points per Apple spec) -->
            {#if footerImage && passType === PKPassType.ESpass}
                <image margin={8} row={6} src={footerImage} stretch="aspectFill" width="100%" />
            {/if}

            <!-- Back fields (additional info) -->
            {#if includeBackFields && structure?.backFields && structure.backFields.length > 0}
                <stacklayout colSpan={$isLandscape ? 2 : 1} marginTop={24} row={7}>
                    <label color={labelColor} fontSize={18 * $fontScale} fontWeight="bold" marginBottom="12" text={lc('additional_information')} />
                    {#each structure.backFields as field}
                        <label color={foregroundColor} marginBottom={12} selectable={true} on:linkTap={onLinkTap}>
                            {#if field.label}
                                <cspan color={labelColor} fontSize={12 * $fontScale} fontWeight="500" lineHeight={FIELD_LINE_HEIGHT} text={renderFieldLabel(field)} />
                            {/if}
                            <cspan color={foregroundColor} fontSize={14 * $fontScale} html={renderFieldValue(field)} linkColor={labelColor} tappable={true} />
                        </label>
                    {/each}
                </stacklayout>
            {/if}

            <!-- Expiration/Relevant date info -->
            {#if passData.expirationDate}
                <label
                    backgroundColor={colorSurfaceContainerHigh}
                    borderRadius={8}
                    colSpan={$isLandscape ? 2 : 1}
                    color={pkpass.isExpired() ? '#ff5252' : colorOnSurface}
                    fontSize={15 * $fontScale}
                    fontWeight="bold"
                    marginTop={16}
                    padding={12}
                    row={8}
                    text={pkpass.isExpired() ? lc('pkpass_expired') : lc('pkpass_expires_at', new Date(passData.expirationDate).toLocaleDateString())}
                    textAlignment="center" />
            {/if}

            {#if pkpass.isVoided()}
                <label
                    backgroundColor="#ff5252"
                    borderRadius={8}
                    colSpan={$isLandscape ? 2 : 1}
                    color="#ffffff"
                    fontSize={15 * $fontScale}
                    fontWeight="bold"
                    marginTop={8}
                    padding={12}
                    row={9}
                    text={lc('pkpass_voided')}
                    textAlignment="center" />
            {/if}
        </gridlayout>
    </scrollview>
</gridlayout>
