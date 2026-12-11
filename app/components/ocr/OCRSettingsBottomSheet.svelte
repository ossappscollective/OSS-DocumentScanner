<script lang="ts">
    import { closeBottomSheet } from '@nativescript-community/ui-bottomsheet/svelte';
    import { alert, confirm } from '@nativescript-community/ui-dialogs';
    import { HorizontalPosition, VerticalPosition } from '@nativescript-community/ui-popover';
    import { showPopover } from '@nativescript-community/ui-popover/svelte';
    import { SegmentedBar } from '@nativescript-community/ui-segmentedbar';
    import { EventData, View } from '@nativescript/core';
    import { onMount } from 'svelte';
    import { showError } from '@shared/utils/showError';
    import { filesize } from 'filesize';
    import { normalizeLanguage, normalizeLanguages, recognizer } from 'plugin-ocr';
    import { lc } from '~/helpers/locale';
    import { ocrService } from '~/services/ocr';
    import { colors } from '~/variables';
    import { getRowCorners } from '~/utils/groupedRows';
    import SheetHeader from '../common/SheetHeader.svelte';
    import Chip from '../widgets/Chip.svelte';
    import { appIcon } from '~/utils/appIcons';
    import { checkOrDownloadOCRLanguages, localizedLanguage, removeObsoleteOCRModels, showSettings } from '~/utils/ui';

    // technique for only specific properties to get updated on store change
    $: ({ colorOnSurface, colorOnSurfaceVariant, colorSurfaceContainer, colorSurfaceContainerLow } = $colors);

    export let languages = ocrService.languagesArray;
    // a sync service may have saved the Tesseract codes
    languages = normalizeLanguages(languages);
    export let showDownloadButton = false;
    // in a bottom sheet which asks to start the OCR: closes with true
    export let askStart = false;
    const qualities = ['fast', 'accurate'] as const;
    const languagesDescription = __IOS__ ? lc('ocr_languages_desc_ios') : lc('ocr_languages_desc_android');

    // the languages which can be read with what is downloaded
    let tesseractOnly = ocrService.tesseractOnly;
    let ready: string[] = [];
    let readByVision = false;
    let toDownload: { id: string; name: string; size: string }[] = [];
    let installed: { kind: 'mnn' | 'tesseract'; id: string; name: string; size: number; dataType: string }[] = [];
    // the models change with the languages, and when downloaded or deleted
    function refresh(selected: string[]) {
        const proposals = ocrService.missingModels(selected);
        readByVision = ocrService.readByVision(selected);
        ready = selected.filter((language) => {
            if (ocrService.readByVision([language])) {
                return false;
            }
            const missing = ocrService.missingModels([language]);
            return !missing.models.length && !missing.tessdata.length;
        });
        toDownload = [
            ...proposals.models.map((model) => ({
                id: model.id,
                name: `${recognizer(model.id)?.name ?? model.id} (${model.languages.map(languageName).join(', ')})`,
                size: filesize(model.bytes, { output: 'string' })
            })),
            ...proposals.tessdata.map((proposal) => ({ id: proposal.name, name: proposal.languages.map(languageName).join(', '), size: '' }))
        ];
        installed = [
            ...ocrService.installedTextModels.map((model) => ({ kind: 'mnn' as const, id: model.id, name: recognizer(model.id)?.name ?? model.id, size: model.size, dataType: '' })),
            ...ocrService.getInstalledModels().map((model) => ({ kind: 'tesseract' as const, id: model.language, name: languageName(model.language), size: model.size, dataType: model.dataType }))
        ];
    }
    $: refresh(languages);

    // in the sheet which asks to start, the caller shows it first: the dialog would be under the sheet
    onMount(async () => {
        if (askStart) {
            return;
        }
        try {
            await removeObsoleteOCRModels();
            refresh(languages);
        } catch (error) {
            showError(error);
        }
    });

    async function showLanguagesToChoose() {
        await alert({
            title: lc('ocr_languages_to_choose'),
            message: ocrService
                .languagesToSelect()
                .map(languageName)
                .sort((first, second) => first.localeCompare(second))
                .join(', '),
            okButtonText: lc('ok')
        });
    }
    function languageName(language: string) {
        return localizedLanguage(normalizeLanguage(language));
    }
    function onQualityChanged(event: EventData) {
        if (event.object instanceof SegmentedBar) {
            ocrService.quality = qualities[event.object.selectedIndex];
            refresh(languages);
        }
    }

    function onTesseractOnlyChanged(event: { value: boolean }) {
        tesseractOnly = event.value;
        ocrService.tesseractOnly = tesseractOnly;
        refresh(languages);
    }

    async function addLanguages(event) {
        try {
            const SearchModal = (await import('~/components/ocr/SelectOCRLanguaguesModal.svelte')).default;
            const anchorView = event.object as View;
            const result: any = await showPopover({
                backgroundColor: colorSurfaceContainer,
                vertPos: VerticalPosition.ALIGN_BOTTOM,
                horizPos: HorizontalPosition.ALIGN_RIGHT,
                view: SearchModal,
                anchor: anchorView,
                props: {
                    selectedLanguages: languages
                }
            });
            if (result) {
                ocrService.addLanguages(result);
                languages.push(result);
                languages = languages;
            }
        } catch (error) {
            showError(error);
        }
    }

    async function removeLanguage(key: string) {
        try {
            ocrService.removeLanguages(key);
            languages.splice(languages.indexOf(key), 1);
            languages = languages;
        } catch (error) {
            showError(error);
        }
    }

    async function deleteModel(model: (typeof installed)[number]) {
        try {
            const confirmed = await confirm({
                cancelButtonText: lc('cancel'),
                message: lc('confirm_delete_ocr_model', model.name),
                okButtonText: lc('delete'),
                title: lc('delete_ocr_model')
            });
            if (!confirmed) {
                return;
            }
            if (model.kind === 'mnn') {
                ocrService.deleteTextModel(model.id);
            } else {
                ocrService.deleteModel(model.dataType, model.id);
            }
            refresh(languages);
        } catch (error) {
            showError(error);
        }
    }

    let downloading = false;
    async function downloadModels() {
        if (downloading) {
            return;
        }
        downloading = true;
        try {
            await checkOrDownloadOCRLanguages({ languages, shouldConfirm: false });
        } catch (error) {
            showError(error);
        } finally {
            downloading = false;
            refresh(languages);
        }
    }

    // the sheet is closed first: the settings page opens under it
    function openSettings() {
        closeBottomSheet(false);
        showSettings({ subSettingsOptions: 'ocr', title: lc('ocr') });
    }

    function getModelPosition(index: number, length: number) {
        return length === 1 ? 'only' : index === 0 ? 'first' : index === length - 1 ? 'last' : 'middle';
    }
</script>

<gesturerootview id="ocrSettingsBottomSheet" rows="auto">
    <stacklayout>
        {#if askStart}
            <SheetHeader
                actionIcon={appIcon('settings')}
                actionLabel={lc('ocr_settings')}
                doneText={lc('start')}
                onAction={openSettings}
                onCancel={() => closeBottomSheet(false)}
                onDone={() => closeBottomSheet(true)}
                title={lc('ocr')} />
        {/if}
        <label class="settingsSectionHeader" text={lc('ocr_engine')} />
        <stacklayout backgroundColor={colorSurfaceContainerLow} margin="0 16 0 16" padding="14 16 14 16" {...getRowCorners('only', __IOS__)}>
            <gridlayout columns="*,auto">
                <label color={colorOnSurface} fontSize={16} text={lc('ocr_tesseract_only')} textWrap={true} verticalAlignment="center" />
                <switch checked={tesseractOnly} col={1} verticalAlignment="center" on:checkedChange={onTesseractOnlyChanged} />
            </gridlayout>
            <label color={colorOnSurfaceVariant} fontSize={14} marginTop={8} text={lc('ocr_tesseract_only_desc')} textWrap={true} />
        </stacklayout>

        <label class="settingsSectionHeader" text={lc('quality')} />
        <stacklayout backgroundColor={colorSurfaceContainerLow} margin="0 16 0 16" padding="14 16 14 16" {...getRowCorners('only', __IOS__)}>
            {#if readByVision}
                <label color={colorOnSurfaceVariant} fontSize={14} text={lc('ocr_vision_desc')} textWrap={true} />
            {:else}
                <segmentedbar selectedIndex={qualities.indexOf(ocrService.quality)} on:selectedIndexChanged={onQualityChanged}>
                    {#each qualities as item (item)}
                        <segmentedbaritem title={lc(`ocr_quality_${item}`)} variant="outline" />
                    {/each}
                </segmentedbar>
                <label color={colorOnSurfaceVariant} fontSize={14} marginTop={8} text={lc('ocr_quality_desc')} textWrap={true} />
            {/if}
            {#if toDownload.length}
                <label color={colorOnSurface} fontSize={14} marginTop={8} textWrap={true}>
                    <span text={lc('ocr_models_to_download')} />
                    {#each toDownload as model (model.id)}
                        <span text={`\n${model.name}${model.size ? ` · ${model.size}` : ''}`} />
                    {/each}
                </label>
                {#if showDownloadButton}
                    <uibutton horizontalAlignment="right" isEnabled={!downloading} marginTop={8} text={lc('download')} on:tap={downloadModels} />
                {/if}
            {/if}
        </stacklayout>

        <gridlayout columns="*,auto">
            <label class="settingsSectionHeader" text={lc('languages')} verticalAlignment="bottom" />
            <uibutton class="icon-btn" col={1} marginRight={16} text="mdi-plus" variant="text" verticalAlignment="bottom" on:tap={addLanguages} />
        </gridlayout>
        <stacklayout backgroundColor={colorSurfaceContainerLow} margin="0 16 0 16" padding="14 16 14 16" {...getRowCorners('only', __IOS__)}>
            <wraplayout>
                {#each languages as language (language)}
                    <Chip rightIcon={ready.includes(language) ? 'mdi-download' : null} text={languageName(language)} on:tap={() => removeLanguage(language)} />
                {/each}
            </wraplayout>
            <label color={colorOnSurfaceVariant} fontSize={14} marginTop={8} text={languagesDescription} textWrap={true} />
            <uibutton horizontalAlignment="right" text={lc('ocr_languages_to_choose')} variant="text" on:tap={showLanguagesToChoose} />
        </stacklayout>

        {#if installed.length && !askStart}
            <label class="settingsSectionHeader" text={lc('downloaded_models')} />
            {#each installed as model, index (model.kind + model.dataType + model.id)}
                <gridlayout
                    backgroundColor={colorSurfaceContainerLow}
                    columns="*,auto"
                    margin={`${index === 0 ? 0 : __IOS__ ? 1 : 2} 16 0 16`}
                    padding="8 8 8 16"
                    {...getRowCorners(getModelPosition(index, installed.length), __IOS__)}>
                    <label color={colorOnSurface} fontSize={14} textWrap={true} verticalAlignment="middle">
                        <span text={model.name} />
                        <span color={colorOnSurfaceVariant} text={`\n${model.kind === 'tesseract' ? `Tesseract ${lc(model.dataType)} · ` : ''}${filesize(model.size, { output: 'string' })}`} />
                    </label>
                    <uibutton class="icon-btn" col={1} text="mdi-delete" variant="text" verticalAlignment="middle" on:tap={() => deleteModel(model)} />
                </gridlayout>
            {/each}
        {/if}
    </stacklayout>
</gesturerootview>
