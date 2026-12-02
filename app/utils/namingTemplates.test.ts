import { describe, expect, it } from 'vitest';
import {
    DEFAULT_NAMING_TEMPLATES,
    NAMING_PLACEHOLDERS,
    addOrUpdateNamingTemplate,
    deleteNamingTemplate,
    formatNamingTemplate,
    getNamingTemplates,
    hasTemplateTokensOrPlaceholders
} from './namingTemplates';

describe('hasTemplateTokensOrPlaceholders', () => {
    it('returns true only when braces placeholders are present', () => {
        expect(hasTemplateTokensOrPlaceholders('{YYYY-MM-DD}.{freetext}')).toBe(true);
        expect(hasTemplateTokensOrPlaceholders('Invoice_{nr}')).toBe(true);
        expect(hasTemplateTokensOrPlaceholders('YYYY-MM-DD_SCAN_HH-mm')).toBe(false);
        expect(hasTemplateTokensOrPlaceholders('L LTS')).toBe(false);
        expect(hasTemplateTokensOrPlaceholders('')).toBe(false);
    });
});

describe('formatNamingTemplate', () => {
    // 2026-11-18T12:40:05.000Z in UTC
    const sampleTimestamp = Date.UTC(2026, 10, 18, 12, 40, 5);

    it('formats {YYYY-MM-DD}.{freetext}.{HH-mm} and cleans spaces', () => {
        expect(
            formatNamingTemplate('{YYYY-MM-DD}.{freetext}.{HH-mm}', {
                date: sampleTimestamp,
                customText: 'Mathe Klausur'
            })
        ).toBe('2026-11-18.Mathe_Klausur.12-40');
    });

    it('preserves literal text like SCAN outside braces', () => {
        expect(
            formatNamingTemplate('{YY-MM-DD}_SCAN_{HH-mm}', {
                date: sampleTimestamp
            })
        ).toBe('26-11-18_SCAN_12-40');
    });

    it('collapses redundant separators when {freetext} is empty', () => {
        expect(
            formatNamingTemplate('{YYYY-MM-DD}.{freetext}.{HH-mm}', {
                date: sampleTimestamp,
                customText: ''
            })
        ).toBe('2026-11-18.12-40');

        expect(
            formatNamingTemplate('{YYYY-MM-DD}_DOC_{freetext}_{HH-mm}', {
                date: sampleTimestamp,
                customText: ''
            })
        ).toBe('2026-11-18_DOC_12-40');
    });

    it('supports {folder}, {pages}, {nr}, {name}, and date/time shorthands', () => {
        expect(
            formatNamingTemplate('{folder}_{date}_{pages}p_{nr}_{name}', {
                date: sampleTimestamp,
                folderName: 'Invoices 2026',
                pageCount: 4,
                counter: 7,
                documentName: 'Receipt'
            })
        ).toBe('Invoices_2026_2026-11-18_4p_007_Receipt');
    });

    it('keeps legacy dayjs formats, timestamp, and iso working when no braces are used', () => {
        expect(formatNamingTemplate('timestamp', { date: sampleTimestamp })).toBe(String(sampleTimestamp));
        expect(formatNamingTemplate('iso', { date: sampleTimestamp, clean: false })).toBe('2026-11-18T12:40:05.000Z');
        expect(formatNamingTemplate('YYYY-MM-DD_HH-mm', { date: sampleTimestamp })).toBe('2026-11-18_12-40');
    });

    it('only exposes braced placeholders without literal separator entries', () => {
        expect(NAMING_PLACEHOLDERS.every((entry) => entry.token.startsWith('{') && entry.token.endsWith('}'))).toBe(true);
    });
});

describe('NamingTemplates CRUD', () => {
    it('returns default templates initially', () => {
        const templates = getNamingTemplates();
        expect(templates.length).toBe(DEFAULT_NAMING_TEMPLATES.length);
        expect(templates[0].pattern).toBe('{YYYY-MM-DD}.{freetext}.{HH-mm}');
    });

    it('adds, updates, and deletes custom naming templates', () => {
        const afterAdd = addOrUpdateNamingTemplate({
            id: 'custom_work',
            name: 'Work Lecture',
            pattern: '{YY-MM-DD}_WORK_{HH-mm}_{freetext}'
        });
        expect(afterAdd.some((tpl) => tpl.id === 'custom_work')).toBe(true);

        const afterUpdate = addOrUpdateNamingTemplate({
            id: 'custom_work',
            name: 'Work Seminar',
            pattern: '{YYYY-MM-DD}_Seminar_{freetext}'
        });
        expect(afterUpdate.find((tpl) => tpl.id === 'custom_work')?.name).toBe('Work Seminar');

        const afterDelete = deleteNamingTemplate('custom_work');
        expect(afterDelete.some((tpl) => tpl.id === 'custom_work')).toBe(false);
    });
});
