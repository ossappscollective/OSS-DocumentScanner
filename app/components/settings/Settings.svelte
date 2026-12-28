<script context="module" lang="ts">
    import { share } from '@akylas/nativescript-app-utils/share';
    import { Template } from '@nativescript-community/svelte-native/components';
    import { CheckBox } from '@nativescript-community/ui-checkbox';
    import { openFilePicker, pickFolder, saveFile } from '@nativescript-community/ui-document-picker';
    import { showBottomSheet } from '@nativescript-community/ui-bottomsheet/svelte';
    import { alert, confirm } from '@nativescript-community/ui-dialogs';
    import { TextField, TextFieldProperties } from '@nativescript-community/ui-textfield';
    import { TextView } from '@nativescript-community/ui-textview';
    import { ApplicationSettings, File, ScrollView, StackLayout, knownFolders, path } from '@nativescript/core';
    import { presentInAppSponsorBottomsheet } from '@shared/utils/inapp-purchase';
    import { Sentry, startSentry, stopSentry } from '@shared/utils/sentry';
    import { showError } from '@shared/utils/showError';
    import { goBack, navigate } from '@shared/utils/svelte/ui';
    import dayjs from 'dayjs';
    import { filesize } from 'filesize';
    import { getLocaleDisplayName, l, lc, lu, selectLanguage, slc } from '~/helpers/locale';
    import { getColorThemeDisplayName, getThemeDisplayName, selectColorTheme, selectTheme } from '~/helpers/theme';
    import { backupWorkerService } from '~/services/backupWorker';
    import { DocumentsService, documentsService } from '~/services/documents';
    import { securityService } from '~/services/security';
    import { disableWalletCards, enableWalletCards, isWalletRoleAvailable, openDefaultAppsSettings, writeWalletSnapshot } from '~/services/wallet';
    import {
        ALWAYS_PROMPT_CROP_EDIT,
        AUTO_SCAN_DELAY,
        AUTO_SCAN_DISTANCETHRESHOLD,
        AUTO_SCAN_DURATION,
        AUTO_SCAN_ENABLED,
        CROP_ENABLED,
        DEFAULT_CARD_ALWAYS_SHOW_NAME,
        DEFAULT_DRAW_FOLDERS_BACKGROUND,
        DEFAULT_EXPORT_DIRECTORY,
        DEFAULT_FONT_CAM_MIRRORED,
        DEFAULT_FORCE_WHITE_BACKGROUND_QRCODE,
        DEFAULT_NB_COLUMNS,
        DEFAULT_NB_COLUMNS_LANDSCAPE,
        DEFAULT_NB_COLUMNS_VIEW,
        DEFAULT_NB_COLUMNS_VIEW_LANDSCAPE,
        DEFAULT_OCR_COPY_USE_SPACE,
        DEFAULT_PDF_OPTIONS_STRING,
        DEFAULT_SHOW_EMPTY_FOLDERS,
        DEFAULT_TRASH_ENABLED,
        DOCUMENT_NAME_FORMAT,
        DOCUMENT_NOT_DETECTED_MARGIN,
        FILENAME_ALLOW_SPACES,
        FILENAME_DATE_FORMAT,
        FILENAME_USE_DOCUMENT_NAME,
        IMG_COMPRESS,
        IMG_FORMAT,
        KEEP_ORIGINAL_IMAGES,
        MAGNIFIER_SENSITIVITY,
        PDFImportImages,
        PDF_IMPORT_IMAGES,
        PREVIEW_RESIZE_THRESHOLD,
        SETTINGS_ALWAYS_PROMPT_CROP_EDIT,
        SETTINGS_CARD_ALWAYS_SHOW_NAME,
        SETTINGS_CROP_ENABLED,
        SETTINGS_DOCUMENT_NAME_FORMAT,
        SETTINGS_DRAW_FOLDERS_BACKGROUND,
        SETTINGS_ENABLE_CRASH_REPORT,
        SETTINGS_FILE_NAME_ALLOW_SPACES,
        SETTINGS_FILE_NAME_FORMAT,
        SETTINGS_FILE_NAME_USE_DOCUMENT_NAME,
        SETTINGS_FONT_CAM_MIRRORED,
        SETTINGS_FORCE_WHITE_BACKGROUND_QRCODE,
        SETTINGS_PKPASS_LIGHT,
        SETTINGS_IMAGE_EXPORT_FORMAT,
        SETTINGS_IMAGE_EXPORT_QUALITY,
        SETTINGS_IMPORT_PDF_IMAGES,
        SETTINGS_KEEP_ORIGINAL_IMAGES,
        SETTINGS_MAGNIFIER_SENSITIVITY,
        SETTINGS_NB_COLUMNS,
        SETTINGS_NB_COLUMNS_LANDSCAPE,
        SETTINGS_NB_COLUMNS_VIEW,
        SETTINGS_NB_COLUMNS_VIEW_LANDSCAPE,
        SETTINGS_OCR_COPY_USE_SPACE,
        SETTINGS_QUICK_TOGGLE_ENABLED,
        SETTINGS_ROOT_DATA_FOLDER,
        SETTINGS_SHOW_EMPTY_FOLDERS,
        SETTINGS_START_ON_CAM,
        SETTINGS_SYNC_ON_START,
        SETTINGS_TRANSFORM_BATCH_SIZE,
        SETTINGS_TRASH_ENABLED,
        SETTINGS_TRASH_REMEMBERED_DELETE_MODE,
        SETTINGS_WALLET_CARDS,
        SETTINGS_WALLET_FAVORITES_ONLY,
        TRANSFORM_BATCH_SIZE,
        USE_SYSTEM_CAMERA
    } from '~/utils/constants';
    import { copyFolderContent, removeFolderContent } from '~/utils/file';
    import { StorageSizes } from '~/utils/originals';
    import { PDF_OPTIONS } from '~/utils/localized_constant';
    import { getSettingsIconProps, getSettingsRowProps } from '~/utils/settingsRows';
    import { restoreSettings } from '~/utils/settings.android';
    import { createView, getNameFormatHTMLArgs, hideLoading, openLink, showLoading, showSnack } from '~/utils/ui';
    import { restartApp, toggleQuickSetting } from '~/utils/utils';
    import { colors, fontScale, fonts, hasCamera, isLandscape } from '~/variables';
    import OCRSettingsBottomSheet from '~/components/ocr/OCRSettingsBottomSheet.svelte';
    import BaseSettingsPage, { getStoreSetting } from '@shared/components/BaseSettingsPage.svelte';
    import AppPageRoot from '~/components/common/AppPageRoot.svelte';
    import { appIcon } from '~/utils/appIcons';
    const version = __APP_VERSION__ + ' Build ' + __APP_BUILD_NUMBER__;
    const variant = 'outline';

    const numberTextFieldProperties = {
        keyboardType: 'integer'
    } as TextFieldProperties;

    const switchItem = (id: string, defaultValue: boolean, title: string, description?: string) => ({
        type: 'switch',
        id,
        title,
        ...(description === undefined ? {} : { description }),
        value: ApplicationSettings.getBoolean(id, defaultValue)
    });
    const sliderItem = (key: string, min: number, max: number, defaultValue: number, title: string, description: string) => ({
        id: 'setting',
        key,
        min,
        max,
        step: 1,
        formatter: (value: number) => value.toFixed(),
        title,
        description,
        type: 'slider',
        rightValue: () => ApplicationSettings.getNumber(key, defaultValue)
    });
    const numberPromptItem = (key: string, defaultValue: number, title: string, description: string) => ({
        id: 'setting',
        key,
        title,
        description,
        rightValue: () => ApplicationSettings.getNumber(key, defaultValue),
        type: 'prompt',
        textFieldProperties: numberTextFieldProperties
    });

    const PDF_OPTIONS_STORE_KEY = 'default_export_options';
    const getPdfOptions = () => getStoreSetting(PDF_OPTIONS_STORE_KEY, DEFAULT_PDF_OPTIONS_STRING);
    const pdfOptionItem = (key: string, props: Record<string, unknown>) => ({
        id: 'store_setting',
        storeKey: PDF_OPTIONS_STORE_KEY,
        storeDefault: DEFAULT_PDF_OPTIONS_STRING,
        key,
        ...props
    });
</script>

<script lang="ts">
    // technique for only specific properties to get updated on store change
    // let { colorOnSurfaceVariant } = $colors;
    // $: ({ colorOnSurfaceVariant } = $colors);

    $: ({ colorOnBackground } = $colors);

    const getRowProps = (item) => getSettingsRowProps(item, $colors, __IOS__);
    const getIconProps = () => getSettingsIconProps($colors, __IOS__);

    let settingsCollectionView: BaseSettingsPage;

    // const searchFilter: string = null;

    const dataSettingsAvailable = __ANDROID__ && android.os.Environment.getExternalStorageState() === 'mounted';

    export let title = null;
    export let id = 'settingsPage';
    const optionsMenu = [
        ...(__IOS__
            ? [
                  { title: 'GitHub', icon: appIcon('github'), onSelect: () => onTap({ id: 'github' }, null) },
                  { title: lc('share'), icon: appIcon('share'), onSelect: () => onTap({ id: 'share' }, null) }
              ]
            : []),
        { title: lc('send_feedback'), onSelect: () => onTap({ id: 'feedback' }, null) }
    ];
    export let subSettingsOptions: string = null;
    export let searchable: boolean = null;
    export let searchItemsProvider: (items: any[], filter: string) => any[] = null;
    export let options: any[] = null;
    if (!options && subSettingsOptions) {
        options = getSubSettings(subSettingsOptions);
    }

    let refresh: (force?: boolean, filter?: string) => void;
    let searchTimer: ReturnType<typeof setTimeout>;
    function onSearchChange(event: { text: string }) {
        const query = event.text?.toLowerCase();
        clearTimeout(searchTimer);
        searchTimer = setTimeout(() => refresh(false, query?.length > 1 ? query : undefined), 500);
    }
    function onSearchCancel() {
        clearTimeout(searchTimer);
        refresh(false, undefined);
    }
    $: bottomItems = __IOS__ && searchEnabled ? [{ search: true }] : [];
    $: searchEnabled = searchable ?? (!subSettingsOptions && !options);

    let documentsStorageSizes: StorageSizes = null;
    async function updateDocumentsStorageSizes() {
        try {
            documentsStorageSizes = await documentsService.getStorageSizes();
            refresh?.();
        } catch (error) {
            showError(error);
        }
    }
    updateDocumentsStorageSizes();

    function getSubSettings(id: string) {
        switch (id) {
            case 'wallet':
                return [
                    {
                        type: 'switch',
                        id: SETTINGS_WALLET_CARDS,
                        title: lc('wallet_cards'),
                        description: securityService.biometricEnabled ? lc('wallet_cards_app_lock') : lc('wallet_cards_desc'),
                        value: ApplicationSettings.getBoolean(SETTINGS_WALLET_CARDS, false) && !securityService.biometricEnabled
                    },
                    switchItem(SETTINGS_WALLET_FAVORITES_ONLY, false, lc('wallet_favorites_only')),
                    {
                        id: 'wallet_default_app',
                        title: lc('wallet_default_app'),
                        description: lc('wallet_default_app_desc')
                    }
                ];
            case 'ocr':
                return [
                    switchItem(SETTINGS_OCR_COPY_USE_SPACE, DEFAULT_OCR_COPY_USE_SPACE, lc('use_space_when__ocr_copy_text'), lc('use_space_when__ocr_copy_text_desc')),
                    { type: 'sectionheader', title: lc('quality') },
                    {
                        type: 'ocr_settings',
                        id: 'ocr_settings'
                    }
                ];
            case 'camera':
                return [
                    ...(__ANDROID__ ? [switchItem('use_system_camera', USE_SYSTEM_CAMERA, lc('use_system_camera'), lc('use_system_camera_desc'))] : []),
                    switchItem(SETTINGS_START_ON_CAM, START_ON_CAM, lc('start_app_on_cam'), lc('start_app_on_cam_desc')),
                    switchItem(SETTINGS_FONT_CAM_MIRRORED, DEFAULT_FONT_CAM_MIRRORED, lc('front_cam_mirrored'), lc('front_cam_mirrored_desc'))
                ];
            case 'security':
                return [
                    ...(__ANDROID__
                        ? [
                              {
                                  type: 'switch',
                                  key: 'allow_screenshot',
                                  title: lc('allow_app_screenshot'),
                                  value: ApplicationSettings.getBoolean('allow_screenshot', true)
                              }
                          ]
                        : []),
                    {
                        type: 'switch',
                        id: 'biometric_lock',
                        title: lc('biometric_lock'),
                        description: lc('biometric_lock_desc'),
                        value: securityService.biometricEnabled
                    },
                    {
                        type: 'switch',
                        id: 'biometric_auto_lock',
                        title: lc('biometric_auto_lock'),
                        description: lc('biometric_auto_lock_desc'),
                        value: securityService.biometricEnabled && securityService.autoLockEnabled
                    }
                ];
            case 'document_detection':
                return [
                    switchItem(SETTINGS_CROP_ENABLED, CROP_ENABLED, lc('crop_enabled')),
                    switchItem(SETTINGS_ALWAYS_PROMPT_CROP_EDIT, ALWAYS_PROMPT_CROP_EDIT, lc('always_prompt_crop_edit'), lc('always_prompt_crop_edit_desc')),
                    numberPromptItem('previewResizeThreshold', PREVIEW_RESIZE_THRESHOLD, lc('preview_resize_threshold'), lc('preview_resize_threshold_desc')),
                    numberPromptItem('documentNotDetectedMargin', DOCUMENT_NOT_DETECTED_MARGIN, lc('document_not_detected_margin'), lc('document_not_detected_margin_desc')),
                    {
                        id: 'setting',
                        key: SETTINGS_MAGNIFIER_SENSITIVITY,
                        min: 10,
                        max: 100,
                        step: 1,
                        formatter: (value) => (value / 100).toFixed(2),
                        transformValue: (value, item) => value / 100,
                        title: lc('magnifier_sensitivity'),
                        description: lc('magnifier_sensitivity_desc'),
                        type: 'slider',
                        rightValue: () => ApplicationSettings.getNumber(SETTINGS_MAGNIFIER_SENSITIVITY, MAGNIFIER_SENSITIVITY),
                        currentValue: () => ApplicationSettings.getNumber(SETTINGS_MAGNIFIER_SENSITIVITY, MAGNIFIER_SENSITIVITY) * 100
                    }
                ];
            case 'autoscan':
                return [
                    switchItem('autoScan', AUTO_SCAN_ENABLED, lc('auto_scan')),
                    numberPromptItem('autoScan_distanceThreshold', AUTO_SCAN_DISTANCETHRESHOLD, lc('auto_scan_distance_threshold'), lc('auto_scan_distance_threshold_desc')),
                    numberPromptItem('autoScan_autoScanDuration', AUTO_SCAN_DURATION, lc('auto_scan_duration'), lc('auto_scan_duration_desc')),
                    numberPromptItem('autoScan_preAutoScanDelay', AUTO_SCAN_DELAY, lc('auto_scan_delay'), lc('auto_scan_delay_desc'))
                ];
            case 'images':
                return [
                    {
                        id: 'setting',
                        key: SETTINGS_IMAGE_EXPORT_FORMAT,
                        title: lc('image_format'),
                        currentValue: () => ApplicationSettings.getString(SETTINGS_IMAGE_EXPORT_FORMAT, IMG_FORMAT),
                        description: lc('image_format_desc'),
                        rightValue: () => ApplicationSettings.getString(SETTINGS_IMAGE_EXPORT_FORMAT, IMG_FORMAT).toUpperCase(),
                        valueType: 'string',
                        values: [
                            { value: 'jpg', title: 'JPEG' },
                            { value: 'png', title: 'PNG' }
                        ]
                    },
                    sliderItem(SETTINGS_IMAGE_EXPORT_QUALITY, 10, 100, IMG_COMPRESS, lc('image_quality'), lc('image_quality_desc')),
                    switchItem(SETTINGS_KEEP_ORIGINAL_IMAGES, KEEP_ORIGINAL_IMAGES, lc('keep_original_images'), lc('keep_original_images_desc'))
                ];
            case 'pdf_import': {
                return [
                    {
                        id: 'setting',
                        key: SETTINGS_IMPORT_PDF_IMAGES,
                        title: lc('import_pdf_images'),
                        description: lc('import_pdf_images_desc'),
                        currentValue: () => ApplicationSettings.getString(SETTINGS_IMPORT_PDF_IMAGES, PDF_IMPORT_IMAGES),
                        rightValue: () => {
                            switch (ApplicationSettings.getString(SETTINGS_IMPORT_PDF_IMAGES, PDF_IMPORT_IMAGES)) {
                                case PDFImportImages.ask:
                                    return PDFImportImages.ask.toUpperCase();
                                case PDFImportImages.never:
                                    return lu('page');
                                case PDFImportImages.always:
                                    return lu('image');
                            }
                        },
                        valueType: 'string',
                        autoSizeListItem: true,
                        fontWeight: 'normal',
                        height: 250,
                        values: [
                            { value: PDFImportImages.ask, title: lc('ask_everytime') },
                            { value: PDFImportImages.never, title: lc('pdf_one_image_per_page') },
                            { value: PDFImportImages.always, title: lc('pdf_one_image_per_pdf_image') }
                        ]
                    }
                ];
            }
            case 'pdf_export':
                return [
                    ...(__ANDROID__
                        ? [
                              {
                                  type: 'rightIcon',
                                  key: 'pdf_export_directory',
                                  title: lc('export_folder'),
                                  defaultValue: DEFAULT_EXPORT_DIRECTORY || lc('please_choose_export_folder'),
                                  description: (item) => ApplicationSettings.getString(item.key, item.defaultValue),
                                  rightBtnIcon: 'mdi-restore',
                                  onTap: async (item) => {
                                      const result = await pickFolder({
                                          multipleSelection: false,
                                          forceSAF: true,
                                          permissions: { write: true, persistable: true, read: true }
                                      });
                                      if (result.folders.length) {
                                          const exportDirectory = result.folders[0];
                                          ApplicationSettings.setString(item.key, exportDirectory);
                                          return true;
                                      }
                                  },
                                  onRightIconTap: (item) => {
                                      ApplicationSettings.remove(item.key);
                                      return true;
                                  }
                              },
                              {
                                  type: 'sectionheader',
                                  title: lc('page_layout')
                              }
                          ]
                        : []),
                    pdfOptionItem('password', {
                        valueType: 'string',
                        title: lc('optional_pdf_password'),
                        type: 'prompt',
                        default: () => getPdfOptions()['password'],
                        textFieldProperties: {
                            secure: true
                        }
                    }),
                    ...Object.keys(PDF_OPTIONS).map((option) =>
                        pdfOptionItem(option, {
                            valueType: typeof getPdfOptions()[option],
                            title: lc(option),
                            rightValue: () => PDF_OPTIONS[option][getPdfOptions()[option]].name,
                            currentValue: () => getPdfOptions()[option],
                            values: Object.keys(PDF_OPTIONS[option]).map((k) => ({ ...PDF_OPTIONS[option][k], value: k }))
                        })
                    ),
                    pdfOptionItem('page_padding', {
                        title: lc('page_padding'),
                        type: 'prompt',
                        textFieldProperties: numberTextFieldProperties,
                        rightValue: () => getPdfOptions()['page_padding']
                    }),
                    {
                        type: 'sectionheader',
                        title: lc('image_settings')
                    },
                    pdfOptionItem('imageSizeThreshold', {
                        title: lc('image_size_threshold'),
                        description: lc('image_size_threshold_desc'),
                        type: 'prompt',
                        textFieldProperties: numberTextFieldProperties,
                        rightValue: () => getPdfOptions()['imageSizeThreshold']
                    }),
                    pdfOptionItem('imageLoadScale', {
                        min: 0.5,
                        max: 10,
                        step: 0.5,
                        formatter: (value: number) => value.toFixed(1),
                        title: lc('image_load_scale'),
                        description: lc('image_load_scale_desc'),
                        type: 'slider',
                        rightValue: () => getPdfOptions()['imageLoadScale']
                    }),
                    pdfOptionItem('jpegQuality', {
                        min: 0,
                        max: 100,
                        step: 1,
                        formatter: (value: number) => value.toFixed(),
                        title: lc('jpeg_quality'),
                        description: lc('pdf_export_jpeg_quality'),
                        type: 'slider',
                        rightValue: () => getPdfOptions()['jpegQuality']
                    })
                ];
            case 'operations':
                return [
                    sliderItem(SETTINGS_TRANSFORM_BATCH_SIZE, 1, 10, TRANSFORM_BATCH_SIZE, lc('transformer_batch_size'), lc('transformer_batch_size_desc')),
                    {
                        id: 'image_processing_settings',
                        title: lc('image_processing_settings'),
                        description: lc('image_processing_settings_desc')
                    }
                ];
            case 'trash':
                return [
                    switchItem(SETTINGS_TRASH_ENABLED, DEFAULT_TRASH_ENABLED, lc('trash_enabled'), lc('trash_enabled_desc')),
                    {
                        id: 'reset_trash_remember',
                        rightBtnIcon: 'mdi-restore',
                        title: lc('reset_deletion_preference'),
                        description: lc('reset_deletion_preference_desc'),
                        onTap: () => ApplicationSettings.remove(SETTINGS_TRASH_REMEMBERED_DELETE_MODE)
                    }
                ];
            case 'folders':
                return [
                    switchItem(SETTINGS_DRAW_FOLDERS_BACKGROUND, DEFAULT_DRAW_FOLDERS_BACKGROUND, lc('folder_color_as_background'), lc('folder_color_as_background_desc')),
                    switchItem(SETTINGS_SHOW_EMPTY_FOLDERS, DEFAULT_SHOW_EMPTY_FOLDERS, lc('show_empty_folders'), lc('show_empty_folders_desc')),
                    {
                        id: 'folder_management',
                        title: lc('manage_folders'),
                        description: lc('manage_folders_desc')
                    }
                ];
            case 'sync':
                return [
                    switchItem(SETTINGS_SYNC_ON_START, false, lc('sync_on_start'), lc('sync_on_start_desc')),
                    {
                        id: 'data_sync',
                        title: lc('data_sync'),
                        description: lc('data_sync_desc')
                    },
                    {
                        id: 'image_sync',
                        title: lc('image_sync'),
                        description: lc('image_sync_desc')
                    },
                    {
                        id: 'pdf_sync',
                        title: lc('pdf_sync'),
                        description: lc('pdf_sync_desc')
                    }
                ];
            case 'debugging':
                return PLAY_STORE_BUILD ? [switchItem(SETTINGS_ENABLE_CRASH_REPORT, PLAY_STORE_BUILD, lc('crash_report'), lc('crash_report_desc'))] : [];
            case 'document_naming':
                return [
                    {
                        id: 'setting',
                        key: SETTINGS_DOCUMENT_NAME_FORMAT,
                        useHTML: true,
                        title: lc('document_name_date_format'),
                        description: lc('document_name_date_format_desc'),
                        full_description: lc('document_name_date_format_fulldesc', ...getNameFormatHTMLArgs()),
                        onLinkTap: ({ link }) => {
                            openLink(link);
                        },
                        valueType: 'string',
                        textFieldProperties: {
                            autocapitalizationType: 'none',
                            autocorrect: false
                        } as TextFieldProperties,
                        rightValue: () => ApplicationSettings.getString(SETTINGS_DOCUMENT_NAME_FORMAT, DOCUMENT_NAME_FORMAT),
                        type: 'prompt'
                    },
                    {
                        type: 'sectionheader',
                        title: lc('export_settings')
                    },
                    switchItem(SETTINGS_FILE_NAME_USE_DOCUMENT_NAME, FILENAME_USE_DOCUMENT_NAME, lc('filename_use_document_name')),
                    switchItem(
                        SETTINGS_FILE_NAME_ALLOW_SPACES,
                        FILENAME_ALLOW_SPACES,
                        lc('filename_allow_spaces'),
                        lc('filename_allow_spaces_desc')
                    ),
                    {
                        id: 'setting',
                        key: SETTINGS_FILE_NAME_FORMAT,
                        useHTML: true,
                        title: lc('filename_date_format'),
                        description: lc('filename_date_format_desc'),
                        full_description: lc('filename_date_format_fulldesc', ...getNameFormatHTMLArgs()),
                        onLinkTap: ({ link }) => {
                            openLink(link);
                        },
                        valueType: 'string',
                        textFieldProperties: {
                            autocapitalizationType: 'none',
                            autocorrect: false
                        } as TextFieldProperties,
                        rightValue: () => ApplicationSettings.getString(SETTINGS_FILE_NAME_FORMAT, FILENAME_DATE_FORMAT),
                        type: 'prompt'
                    }
                ];
            case 'storage':
                return [
                    {
                        id: 'storage_usage',
                        title: lc('documents_storage'),
                        description: lc('documents_storage_desc'),
                        rightValue: () => (documentsStorageSizes ? filesize(documentsStorageSizes.total, { output: 'string' }) : null)
                    },
                    ...(dataSettingsAvailable
                        ? [
                              {
                                  id: 'setting',
                                  key: 'storage_location',
                                  title: lc('storage_location'),
                                  currentValue: () => (documentsService.rootDataFolder === knownFolders.externalDocuments().path ? 'sdcard' : 'internal'),
                                  description: () => (documentsService.rootDataFolder === knownFolders.externalDocuments().path ? lc('sdcard') : lc('internal_storage')),
                                  values: [
                                      { value: 'internal', title: lc('internal_storage') },
                                      { value: 'sdcard', title: lc('sdcard') }
                                  ],
                                  onResult: async (data) => {
                                      try {
                                          const current = documentsService.rootDataFolder === knownFolders.externalDocuments().path ? 'sdcard' : 'internal';
                                          if (current !== data) {
                                              const confirmed = await confirm({
                                                  title: lc('move_data'),
                                                  message: lc('move_data_desc'),
                                                  okButtonText: lc('ok'),
                                                  cancelButtonText: lc('cancel')
                                              });
                                              if (confirmed) {
                                                  const srcFolder = documentsService.rootDataFolder;
                                                  let dstFolder: string;
                                                  if (data === 'sdcard') {
                                                      dstFolder = knownFolders.externalDocuments().path;
                                                  } else {
                                                      dstFolder = knownFolders.documents().path;
                                                  }
                                                  showLoading(lc('moving_files'));
                                                  const srcDbPath = path.join(srcFolder, DocumentsService.DB_NAME);
                                                  // the db is in WAL mode: flush it into the file before copying it
                                                  await documentsService.db.db.execute('PRAGMA wal_checkpoint(TRUNCATE)');
                                                  await File.fromPath(srcDbPath).copy(path.join(dstFolder, DocumentsService.DB_NAME));
                                                  await copyFolderContent(path.join(srcFolder, 'data'), path.join(dstFolder, 'data'));
                                                  ApplicationSettings.setString(SETTINGS_ROOT_DATA_FOLDER, dstFolder);
                                                  await File.fromPath(srcDbPath).remove();
                                                  await removeFolderContent(path.join(srcFolder, 'data'));
                                                  await alert({
                                                      cancelable: false,
                                                      message: lc('restart_app'),
                                                      okButtonText: lc('restart')
                                                  });
                                                  restartApp();
                                              }
                                          }
                                      } catch (error) {
                                          showError(error);
                                      } finally {
                                          hideLoading();
                                      }
                                  }
                              }
                          ]
                        : [])
                ];
            case 'appearance':
                return [
                    {
                        id: 'theme',
                        description: () => getThemeDisplayName(),
                        title: lc('theme.title')
                    },
                    {
                        id: 'color_theme',
                        description: () => getColorThemeDisplayName(),
                        title: lc('color_theme.title')
                    },
                    switchItem('auto_black', false, lc('auto_black')),
                    sliderItem(SETTINGS_NB_COLUMNS, 1, 7, DEFAULT_NB_COLUMNS, lc('nb_columns'), lc('nb_columns_desc')),
                    sliderItem(SETTINGS_NB_COLUMNS_LANDSCAPE, 1, 7, DEFAULT_NB_COLUMNS_LANDSCAPE, lc('nb_columns_landscape'), lc('nb_columns_landscape_desc')),
                    ...(CARD_APP
                        ? [switchItem(SETTINGS_CARD_ALWAYS_SHOW_NAME, DEFAULT_CARD_ALWAYS_SHOW_NAME, lc('always_show_card_name'))]
                        : [
                              sliderItem(SETTINGS_NB_COLUMNS_VIEW, 1, 7, DEFAULT_NB_COLUMNS_VIEW, lc('nb_columns_view'), lc('nb_columns_view_desc')),
                              sliderItem(SETTINGS_NB_COLUMNS_VIEW_LANDSCAPE, 1, 7, DEFAULT_NB_COLUMNS_VIEW_LANDSCAPE, lc('nb_columns_view_landscape'), lc('nb_columns_view_landscape_desc'))
                          ]),
                    ...(CARD_APP
                        ? [switchItem(SETTINGS_FORCE_WHITE_BACKGROUND_QRCODE, DEFAULT_FORCE_WHITE_BACKGROUND_QRCODE, lc('force_white_background_qrcode'), lc('force_white_background_qrcode_desc'))]
                        : []),
                    ...(CARD_APP ? [switchItem(SETTINGS_PKPASS_LIGHT, false, lc('pkpass_light'), lc('pkpass_light_desc'))] : []),
                    ...(__ANDROID__
                        ? [
                              {
                                  type: 'switch',
                                  id: 'quicktoggle',
                                  title: lc('show_quicksettings_tile'),
                                  description: lc('show_quicktoggle_desc'),
                                  value: ApplicationSettings.getBoolean(SETTINGS_QUICK_TOGGLE_ENABLED, false)
                              }
                          ]
                        : [])
                ];
            default:
                break;
        }
    }

    function subSettingsItem(id: string, icon: string, title: string, description: string) {
        return { id: 'sub_settings', icon, title, description, options: () => getSubSettings(id) };
    }

    function getAvailableOptions(force?: boolean, filter?: string) {
        return (
            options || [
                {
                    type: 'header',
                    title: lc('donate')
                },
                {
                    type: 'sectionheader',
                    title: lc('general')
                },
                {
                    id: 'language',
                    icon: 'mdi-translate',
                    description: () => getLocaleDisplayName(),
                    title: lc('language')
                },
                {
                    id: 'sub_settings',
                    options: () => getSubSettings('appearance'),
                    icon: 'mdi-cards-outline',
                    description: () => lc('appearance_settings'),
                    title: lc('appearance')
                },
                ...(__ANDROID__ || securityService.biometricsAvailable ? [subSettingsItem('security', 'mdi-fingerprint', lc('security'), lc('security_settings'))] : []),
                ...(isWalletRoleAvailable() ? [subSettingsItem('wallet', 'mdi-wallet', lc('system_wallet'), lc('system_wallet_settings'))] : []),
                { type: 'sectionheader', title: lc('scan') },
                ...($hasCamera ? [subSettingsItem('camera', 'mdi-camera', lc('camera'), lc('camera_settings'))] : []),
                subSettingsItem('document_detection', 'mdi-text-box-search', lc('document_detection'), lc('document_detection_settings')),
                subSettingsItem('ocr', 'mdi-ocr', lc('ocr'), lc('ocr_settings')),
                ...($hasCamera ? [subSettingsItem('autoscan', 'mdi-file-star-four-points', lc('autoscan'), lc('autoscan_settings'))] : []),
                { type: 'sectionheader', title: lc('documents') },
                subSettingsItem('document_naming', 'mdi-file-document-edit', lc('document_naming_template'), lc('document_naming_settings')),
                subSettingsItem('pdf_import', 'mdi-file-pdf-box', lc('pdf_import'), lc('pdf_import_settings')),
                subSettingsItem('pdf_export', 'mdi-file-pdf-box', lc('pdf_export'), lc('pdf_export_settings')),
                subSettingsItem('images', 'mdi-image', lc('image_settings'), lc('image_settings_desc')),
                subSettingsItem('operations', 'mdi-function', lc('operations'), lc('operations_settings_desc')),
                subSettingsItem('folders', 'mdi-folder-multiple', lc('folders'), lc('folders_settings_desc')),
                subSettingsItem('trash', 'mdi-trash-can-outline', lc('trash'), lc('trash_settings')),
                { type: 'sectionheader', title: lc('data') },
                subSettingsItem('storage', 'mdi-database-outline', lc('storage'), lc('storage_settings_desc')),
                subSettingsItem('sync', 'mdi-sync', lc('sync'), lc('sync_settings_desc')),
                {
                    type: 'sectionheader',
                    title: lc('backup_restore')
                },
                {
                    id: 'create_backup',
                    title: lc('create_backup'),
                    description: lc('create_backup_desc')
                },
                {
                    id: 'restore_backup',
                    title: lc('restore_backup'),
                    description: lc('restore_backup_desc')
                },
                {
                    type: 'sectionheader',
                    title: lc('settings.title')
                },
                {
                    id: 'export_settings',
                    title: lc('export_settings'),
                    description: lc('export_settings_desc')
                },
                {
                    id: 'import_settings',
                    title: lc('import_settings'),
                    description: lc('import_settings_desc')
                },
                { type: 'sectionheader', title: lc('about') },
                ...(PLAY_STORE_BUILD ? [subSettingsItem('debugging', 'mdi-bug-outline', lc('debugging'), lc('debugging_settings_desc'))] : []),
                {
                    id: 'third_party',
                    title: lc('third_parties'),
                    description: lc('list_used_third_parties')
                },
                ...(PLAY_STORE_BUILD
                    ? [
                          {
                              type: 'rightIcon',
                              id: 'review',
                              rightBtnIcon: 'mdi-chevron-right',
                              title: lc('review_application')
                          }
                      ]
                    : [])
            ]
        );
    }

    async function onLongPress(id, event) {
        try {
            switch (id) {
                case 'version':
                    if (SENTRY_ENABLED) {
                        throw new Error('test error');
                    }
            }
        } catch (error) {
            showError(error);
        }
    }
    function updateItem(item, key = 'key') {
        settingsCollectionView?.updateItem?.(item, key);
    }
    async function onTap(item, event) {
        try {
            switch (item.id) {
                case 'create_backup':
                    try {
                        showLoading(lc('creating_backup'));
                        const backupPath = await backupWorkerService.createBackup();
                        await hideLoading();
                        if (backupPath) {
                            showSnack({ message: lc('backup_created') });
                            DEV_LOG && console.log('create_backup done', backupPath);
                        }
                    } catch (error) {
                        DEV_LOG && console.log('error while creating backup', error);
                        await hideLoading();
                        showError(error);
                    }
                    break;
                case 'restore_backup':
                    try {
                        const result = await openFilePicker({
                            extensions: ['zip'],
                            multipleSelection: false,
                            pickerMode: 0,
                            forceSAF: true
                        });

                        const zipPath = result.files[0];
                        DEV_LOG && console.log('restore_backup from file picker', zipPath, zipPath && File.exists(zipPath));

                        if (zipPath && File.exists(zipPath)) {
                            showLoading(lc('restoring_backup'));
                            await backupWorkerService.restoreBackup(zipPath);
                            await hideLoading();
                            showSnack({ message: lc('backup_restored') });
                        }
                    } catch (error) {
                        await hideLoading();
                        showError(error);
                    }
                    break;
                case 'export_settings':
                    const jsonStr = ApplicationSettings.getAllJSON();
                    if (jsonStr) {
                        const result = await saveFile({
                            name: `${__APP_ID__}_settings_${dayjs().format('YYYY-MM-DD')}.json`,
                            data: jsonStr,
                            forceSAF: true
                        });
                        DEV_LOG && console.log('export_settings done', result, jsonStr);
                    }
                    break;
                case 'import_settings':
                    const result = await openFilePicker({
                        extensions: ['json'],

                        multipleSelection: false,
                        pickerMode: 0,
                        forceSAF: true
                    });
                    const filePath = result.files[0];
                    DEV_LOG && console.log('import_settings from file picker', filePath, filePath && File.exists(filePath));
                    if (filePath && File.exists(filePath)) {
                        showLoading();
                        await restoreSettings(filePath);
                        await hideLoading();
                        if (__ANDROID__) {
                            const result = await confirm({
                                message: lc('restart_app'),
                                okButtonText: lc('restart'),
                                cancelButtonText: lc('later')
                            });
                            if (result) {
                                restartApp();
                            }
                        } else {
                            showSnack({ message: lc('please_restart_app') });
                        }
                    }
                    break;
                case 'github':
                    openLink(GIT_URL);
                    break;
                case 'language':
                    await selectLanguage();
                    break;
                case 'theme':
                    await selectTheme();
                    break;
                case 'wallet_default_app':
                    openDefaultAppsSettings();
                    break;
                case 'color_theme':
                    await selectColorTheme();
                    break;
                case 'share':
                    await share({
                        message: GIT_URL
                    });
                    break;
                case 'review':
                    openLink(STORE_REVIEW_LINK);
                    break;
                case 'sponsor':
                    switch (item.type) {
                        case 'librepay':
                            openLink('https://liberapay.com/farfromrefuge');
                            break;
                        case 'patreon':
                            openLink('https://patreon.com/farfromrefuge');
                            break;

                        default:
                            if (__IOS__ && PLAY_STORE_BUILD) {
                                presentInAppSponsorBottomsheet();
                            } else {
                                // Apple wants us to use in-app purchase for donations => taking 30% ...
                                // so lets just open github and ask for love...
                                openLink(__IOS__ ? GIT_URL : SPONSOR_URL);
                            }
                            break;
                    }
                    break;
                case 'third_party':
                    const ThirdPartySoftwareBottomSheet = (await import('~/components/settings/ThirdPartySoftwareBottomSheet.svelte')).default;
                    showBottomSheet({
                        skipCollapsedState: true,
                        view: ThirdPartySoftwareBottomSheet
                    });
                    break;
                case 'feedback': {
                    if (SENTRY_ENABLED) {
                        const view = createView(ScrollView);
                        const stackLayout = createView(StackLayout, {
                            padding: 10
                        });
                        const commentsTF = createView(TextView, {
                            hint: lc('comments'),
                            variant: 'outline',
                            height: 150,
                            returnKeyType: 'done'
                        });
                        const emailTF = createView(TextField, {
                            hint: lc('email'),
                            variant,
                            autocapitalizationType: 'none',
                            autocorrect: false,
                            keyboardType: 'email',
                            returnKeyType: 'next'
                        });
                        const nameTF = createView(TextField, {
                            hint: lc('name'),
                            variant,
                            returnKeyType: 'next'
                        });
                        stackLayout.addChild(nameTF);
                        stackLayout.addChild(emailTF);
                        stackLayout.addChild(commentsTF);
                        view.content = stackLayout;
                        const result = await confirm({
                            title: lc('send_feedback'),
                            okButtonText: l('send'),
                            cancelButtonText: l('cancel'),
                            view
                        });
                        if (result && nameTF.text?.length && commentsTF.text?.length) {
                            const eventId = Sentry.captureMessage('User Feedback');

                            Sentry.captureUserFeedback({
                                event_id: eventId,
                                name: nameTF.text,
                                email: emailTF.text,
                                comments: commentsTF.text
                            });
                            Sentry.flush();
                            showSnack({ message: l('feedback_sent') });
                        }
                    } else {
                        openLink(GIT_URL + '/issues');
                    }
                    break;
                }
                case 'image_processing_settings': {
                    const view = (await import('~/components/widgets/ImageProcessingSettingsBottomSheet.svelte')).default;
                    await showBottomSheet({
                        view,
                        keepStatusBarStyle: true,
                        skipCollapsedState: true
                    });
                    break;
                }
                case 'storage_usage': {
                    const storageView = (await import('~/components/settings/StorageView.svelte')).default;
                    navigate({ page: storageView });
                    break;
                }
                case 'folder_management': {
                    const folderManagementView = (await import('~/components/settings/FolderManagementView.svelte')).default;
                    navigate({ page: folderManagementView });
                    break;
                }
                case 'data_sync':
                case 'image_sync':
                case 'pdf_sync':
                    const component = (await import('~/components/settings/sync/SyncListSettings.svelte')).default;
                    navigate({
                        page: component,
                        props: {
                            title: item.title,
                            type: item.id.split('_')[0]
                        }
                    });
                    break;
                default: {
                    const needsUpdate = await item.onTap?.(item, event);
                    if (needsUpdate) {
                        updateItem(item);
                    }
                    break;
                }
            }
        } catch (err) {
            showError(err);
        } finally {
            hideLoading();
        }
    }

    async function onCheckBox(item, event) {
        const value = event.value;
        switch (item.id) {
            case 'biometric_lock':
                if (value) {
                    try {
                        await securityService.enableBiometric();
                    } catch (error) {
                        const errorMessage = typeof error?.message === 'string' ? error.message.replace(/^[\w.$]+(Exception|Error):\s*/, '') : null;
                        showError(errorMessage || error, { showAsSnack: true });
                        const checkboxView = event.object as CheckBox;
                        checkboxView.checked = item.value = false;
                        // showError(error);
                    }
                } else {
                    try {
                        securityService.clear();
                        await securityService.disableBiometric();
                    } catch (error) {
                        const checkboxView = event.object as CheckBox;
                        checkboxView.checked = item.value = true;
                        // showError(error);
                    }
                }
                return true;
            case 'biometric_auto_lock':
                securityService.autoLockEnabled = value;
                return true;

            case 'quicktoggle': {
                if (__ANDROID__) {
                    toggleQuickSetting(value);
                }
                return true;
            }
            case SETTINGS_WALLET_CARDS: {
                const checkboxView = event.object as CheckBox;
                try {
                    if (!value) {
                        await disableWalletCards();
                        return true;
                    }
                    // the codes would be visible without unlocking the app
                    if (securityService.biometricEnabled) {
                        checkboxView.checked = item.value = false;
                        showSnack({ message: lc('wallet_cards_app_lock') });
                        return true;
                    }
                    const confirmed = await confirm({
                        title: lc('wallet_cards'),
                        message: lc('wallet_cards_warning'),
                        okButtonText: lc('ok'),
                        cancelButtonText: lc('cancel')
                    });
                    if (confirmed) {
                        await enableWalletCards();
                    } else {
                        checkboxView.checked = item.value = false;
                    }
                } catch (error) {
                    showError(error);
                }
                return true;
            }
            case SETTINGS_WALLET_FAVORITES_ONLY:
                ApplicationSettings.setBoolean(item.id, value);
                writeWalletSnapshot().catch(showError);
                return true;
            case SETTINGS_ENABLE_CRASH_REPORT: {
                ApplicationSettings.setBoolean(item.key || item.id, value);
                if (value) {
                    startSentry();
                } else {
                    stopSentry();
                }
                return true;
            }
            default:
                return false; // default persistence in SettingsCollectionView
        }
    }
    $: refresh?.();
</script>

<BaseSettingsPage
    bind:this={settingsCollectionView}
    {id}
    getItemProps={getRowProps}
    getLeftIconProps={getIconProps}
    groupRows={true}
    {onCheckBox}
    onItemLongPress={(item, event) => onLongPress(item.id, event)}
    onItemTap={onTap}
    optionsProvider={getAvailableOptions}
    pageComponent={AppPageRoot}
    {searchEnabled}
    {searchItemsProvider}
    sectionHeaderClass="settingsSectionHeader"
    title={title || $slc('settings.title')}
    bind:refresh>
    <appBar
        slot="appBar"
        {bottomItems}
        color={colorOnBackground}
        iosIconRenderingMode="alwaysTemplate"
        scrollBehavior="lift"
        scrollTargetId="settingsCollectionView"
        searchHint={lc('search')}
        searchMode="collapsible"
        searchPlacement="integrated"
        searchable={searchEnabled}
        size={__IOS__ && !$isLandscape ? 'large' : 'small'}
        title={title || $slc('settings.title')}
        ios:translucent={true}
        on:searchChange={onSearchChange}
        on:searchCancel={onSearchCancel}>
        {#if __ANDROID__}
            <appBarSearchField><textfield backgroundColor="transparent" floating={false} fontSize={16} hint={lc('search')} returnKeyType="search" variant="none" /></appBarSearchField>
            <navigationButton {...{ 'android.systemIcon': 'ic_menu_back' }} on:tap={() => goBack()} />
            <appBarItem icon={appIcon('github')} text="GitHub" on:tap={() => onTap({ id: 'github' }, null)} />
            <appBarItem icon={appIcon('share')} text={lc('share')} on:tap={() => onTap({ id: 'share' }, null)} />
        {/if}
        <appBarItem icon={appIcon('more')} ios.position="right" menu={optionsMenu} />
    </appBar>

    <Template key="header" let:item>
        <gridlayout columns="*,auto,auto" padding="10 16 0 16" rows="auto,auto">
            <stacklayout
                backgroundColor="#ea4bae"
                borderRadius={10}
                horizontalAlignment="center"
                margin="10 16 0 16"
                orientation="horizontal"
                padding={10}
                rippleColor="white"
                verticalAlignment="center"
                on:tap={(event) => onTap({ id: 'sponsor' }, event)}>
                <label color="white" fontFamily={$fonts.mdi} fontSize={26} marginRight={10} text="mdi-heart" verticalAlignment="center" />
                <label color="white" fontSize={12 * $fontScale} text={item.title} textWrap={true} verticalAlignment="center" />
            </stacklayout>
            {#if __ANDROID__}
                <image
                    borderRadius={6}
                    col={1}
                    height={40}
                    margin="0 10 0 10"
                    rippleColor="white"
                    src="~/assets/images/librepay.png"
                    verticalAlignment="center"
                    on:tap={(event) => onTap({ id: 'sponsor', type: 'librepay' }, event)} />
                <image
                    borderRadius={6}
                    col={2}
                    height={40}
                    rippleColor="#f96754"
                    src="~/assets/images/patreon.png"
                    verticalAlignment="center"
                    on:tap={(event) => onTap({ id: 'sponsor', type: 'patreon' }, event)} />
            {/if}

            <stacklayout col={0} colSpan={3} horizontalAlignment="center" marginBottom={0} marginTop={20} row={1} verticalAlignment="center">
                <image borderRadius={25} height={50} horizontalAlignment="center" src="res://icon" width={50} />
                <label fontSize={13 * $fontScale} marginTop={4} text={version} on:longPress={(event) => onLongPress('version', event)} />
            </stacklayout>
        </gridlayout>
    </Template>

    <Template key="ocr_settings" let:item>
        <OCRSettingsBottomSheet onlySettings={true} showDownloadButton={true} showQualityTitle={false} />
    </Template>
</BaseSettingsPage>
