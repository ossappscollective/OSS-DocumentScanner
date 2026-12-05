import { ApplicationSettings } from '@nativescript/core';
import dayjs from 'dayjs';
import { FILENAME_DATE_FORMAT } from '~/utils/constants';

export const SETTINGS_NAMING_TEMPLATES = 'naming_templates';
export const SETTINGS_ACTIVE_NAMING_PATTERN = 'active_naming_pattern';
export const SETTINGS_DEFAULT_CUSTOM_TEXT = 'default_naming_custom_text';

export interface NamingTemplate {
    id: string;
    name: string;
    pattern: string;
    defaultCustomText?: string;
    targetRemoteFolder?: string;
}

export interface NamingPlaceholderInfo {
    label: string;
    token: string;
}

export const NAMING_PLACEHOLDERS: NamingPlaceholderInfo[] = [
    { label: '{YYYY-MM-DD}', token: '{YYYY-MM-DD}' },
    { label: '{YY-MM-DD}', token: '{YY-MM-DD}' },
    { label: '{DD.MM.YYYY}', token: '{DD.MM.YYYY}' },
    { label: '{HH-mm}', token: '{HH-mm}' },
    { label: '{HH-mm-ss}', token: '{HH-mm-ss}' },
    { label: '{freetext}', token: '{freetext}' },
    { label: '{folder}', token: '{folder}' },
    { label: '{pages}', token: '{pages}' },
    { label: '{nr}', token: '{nr}' }
];

export const DEFAULT_NAMING_TEMPLATES: NamingTemplate[] = [
    { id: 'date_dot_custom_dot_time', name: 'YYYY-MM-DD.Freetext.HH-mm', pattern: '{YYYY-MM-DD}.{freetext}.{HH-mm}' },
    { id: 'date_under_custom_under_time', name: 'YYYY-MM-DD_Freetext_HH-mm', pattern: '{YYYY-MM-DD}_{freetext}_{HH-mm}' },
    { id: 'custom_first_ts', name: 'Freetext_YYYY-MM-DD_HH-mm', pattern: '{freetext}_{YYYY-MM-DD}_{HH-mm}' },
    { id: 'custom_dot_date', name: 'Freetext.YYYY-MM-DD', pattern: '{freetext}.{YYYY-MM-DD}' },
    { id: 'date_only_custom', name: 'YYYY-MM-DD_Freetext', pattern: '{YYYY-MM-DD}_{freetext}' },
    { id: 'de_date_custom', name: 'DD.MM.YYYY_Freetext_HH-mm', pattern: '{DD.MM.YYYY}_{freetext}_{HH-mm}' },
    { id: 'scan_short_ts_custom', name: 'YY-MM-DD_SCAN_HH-mm_Freetext', pattern: '{YY-MM-DD}_SCAN_{HH-mm}_{freetext}' },
    { id: 'scan_short_ts', name: 'YY-MM-DD_SCAN_HH-mm', pattern: '{YY-MM-DD}_SCAN_{HH-mm}' },
    { id: 'compact_iso_custom', name: 'YYYYMMDD_HHmmss_Freetext', pattern: '{YYYYMMDD}_{HHmmss}_{freetext}' },
    { id: 'folder_date_custom', name: 'Folder_YYYY-MM-DD_Freetext', pattern: '{folder}_{YYYY-MM-DD}_{freetext}' },
    { id: 'custom_only', name: 'Freetext', pattern: '{freetext}' }
];

export interface FormatNamingOptions {
    date?: number | Date;
    customText?: string;
    folderName?: string;
    pageCount?: number;
    counter?: number;
    documentName?: string;
    clean?: boolean;
}

export function cleanTemplateFilename(str: string, wsRep: (char: string) => string = () => '_'): string {
    return str.replace(/[\x00-\x1F\x7F"*/<>?\\:|]+/g, wsRep).replace(/\s/g, wsRep);
}

export function hasTemplateTokensOrPlaceholders(pattern?: string): boolean {
    return !!pattern && /\{[^}]+\}/.test(pattern);
}

export function getDefaultCustomText(): string {
    return ApplicationSettings.getString(SETTINGS_DEFAULT_CUSTOM_TEXT, '') || '';
}

export function setDefaultCustomText(text: string): void {
    ApplicationSettings.setString(SETTINGS_DEFAULT_CUSTOM_TEXT, (text || '').trim());
}

export function getActiveNamingPattern(fallback = '{YYYY-MM-DD}.{freetext}.{HH-mm}'): string {
    return ApplicationSettings.getString(SETTINGS_ACTIVE_NAMING_PATTERN, '') || fallback;
}

export function setActiveNamingPattern(pattern: string): void {
    if (pattern && pattern.trim()) {
        ApplicationSettings.setString(SETTINGS_ACTIVE_NAMING_PATTERN, pattern.trim());
    }
}

function resolvePlaceholder(key: string, dateObj: dayjs.Dayjs, options: FormatNamingOptions): string {
    switch (key.toLowerCase()) {
        case 'freetext':
        case 'freitext':
        case 'customtext':
        case 'text':
        case 'custom':
        case 'note':
        case 'title':
            return options.customText?.trim() || '';
        case 'date':
        case 'datum':
            return dateObj.format('YYYY-MM-DD');
        case 'time':
        case 'zeit':
            return dateObj.format('HH-mm');
        case 'timestamp':
            return String(dateObj.valueOf());
        case 'iso':
            return dateObj.toISOString();
        case 'folder':
        case 'ordner':
            return options.folderName?.trim() || '';
        case 'pages':
        case 'seiten':
            return options.pageCount !== undefined && options.pageCount !== null ? String(options.pageCount) : '';
        case 'nr':
        case 'counter':
            return options.counter !== undefined && options.counter !== null ? String(options.counter).padStart(3, '0') : '';
        case 'name':
            return options.documentName?.trim() || '';
        default:
            if (/^[YMDHmsS\-_/:. ]+$/.test(key)) {
                return dateObj.format(key);
            }
            return key;
    }
}

/**
 * Formats a naming pattern supporting `{placeholder}` tokens evaluated lazily on demand,
 * as well as legacy dayjs format strings (when no `{}` placeholder is present).
 */
export function formatNamingTemplate(pattern?: string, options: FormatNamingOptions = {}): string {
    const { clean = true, date } = options;
    const rawPattern = (pattern ?? FILENAME_DATE_FORMAT).trim();
    const dateObj = dayjs(date);

    let result: string;
    if (!rawPattern || rawPattern === 'timestamp') {
        result = String(dateObj.valueOf());
    } else if (rawPattern === 'iso') {
        result = dateObj.toISOString();
    } else if (!hasTemplateTokensOrPlaceholders(rawPattern)) {
        result = dateObj.format(rawPattern);
    } else {
        let hadEmptyPlaceholder = false;
        result = rawPattern.replace(/\{([^}]+)\}/g, (_match, rawKey) => {
            const value = resolvePlaceholder(rawKey.trim(), dateObj, options);
            if (!value) {
                hadEmptyPlaceholder = true;
            }
            return value;
        });

        if (hadEmptyPlaceholder) {
            result = result
                .replace(/\.{2,}/g, '.')
                .replace(/_{2,}/g, '_')
                .replace(/-{2,}/g, '-')
                .replace(/([._-])[._-]+/g, '$1')
                .replace(/^[._-]+|[._-]+$/g, '');
        }
    }

    return clean ? cleanTemplateFilename(result) : result;
}

export function getNamingTemplates(): NamingTemplate[] {
    try {
        const raw = ApplicationSettings.getString(SETTINGS_NAMING_TEMPLATES, '');
        if (!raw) {
            return [...DEFAULT_NAMING_TEMPLATES];
        }
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length > 0) {
            const validSaved = parsed.filter((tpl) => tpl && typeof tpl.id === 'string' && typeof tpl.pattern === 'string');
            const existingIds = new Set(validSaved.map((tpl) => tpl.id));
            const existingPatterns = new Set(validSaved.map((tpl) => tpl.pattern));
            const missingDefaults = DEFAULT_NAMING_TEMPLATES.filter((defTpl) => !existingIds.has(defTpl.id) && !existingPatterns.has(defTpl.pattern));
            return [...missingDefaults, ...validSaved];
        }
    } catch {
        // ignore corrupted JSON and return defaults
    }
    return [...DEFAULT_NAMING_TEMPLATES];
}

export function saveNamingTemplates(templates: NamingTemplate[]): void {
    ApplicationSettings.setString(SETTINGS_NAMING_TEMPLATES, JSON.stringify(templates));
}

export function addOrUpdateNamingTemplate(template: Omit<NamingTemplate, 'id'> & { id?: string }): NamingTemplate[] {
    const current = getNamingTemplates();
    const id = template.id || `tpl_${Date.now()}`;
    const entry: NamingTemplate = {
        id,
        name: template.name?.trim() || template.pattern.trim(),
        pattern: template.pattern.trim(),
        ...(template.defaultCustomText ? { defaultCustomText: template.defaultCustomText } : {}),
        ...(template.targetRemoteFolder ? { targetRemoteFolder: template.targetRemoteFolder } : {})
    };
    const existingIdx = current.findIndex((tpl) => tpl.id === id);
    if (existingIdx >= 0) {
        current[existingIdx] = entry;
    } else {
        current.push(entry);
    }
    saveNamingTemplates(current);
    return current;
}

export function deleteNamingTemplate(id: string): NamingTemplate[] {
    const current = getNamingTemplates().filter((tpl) => tpl.id !== id);
    const finalTemplates = current.length > 0 ? current : [...DEFAULT_NAMING_TEMPLATES];
    saveNamingTemplates(finalTemplates);
    return finalTemplates;
}
