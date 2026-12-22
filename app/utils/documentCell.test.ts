import dayjs from 'dayjs';
import localizedFormat from 'dayjs/plugin/localizedFormat';
import { describe, expect, it } from 'vitest';
import { DOCUMENT_NAME_FORMAT } from '~/utils/constants';
import { getFormatedDateForFilename } from '~/utils/utils.common';
import { getInfoPill, getSyncDots, getSyncedServices, getTileRadius, isAutoName } from './documentCell';

dayjs.extend(localizedFormat);

describe('isAutoName', () => {
    const createdDate = Date.UTC(2026, 11, 18, 17, 59, 41);
    const defaultName = getFormatedDateForFilename(createdDate, DOCUMENT_NAME_FORMAT, false);

    it('is true without a name', () => {
        expect(isAutoName(undefined, createdDate)).toBe(true);
        expect(isAutoName('', createdDate)).toBe(true);
    });
    it('is true for the default name of the document', () => {
        expect(defaultName).toMatch(/\d+:\d+:\d+/);
        expect(isAutoName(defaultName, createdDate)).toBe(true);
    });
    it('is false for a user name', () => {
        expect(isAutoName('Rental contract', createdDate)).toBe(false);
    });
    it('is false for the default name followed by a user text', () => {
        expect(isAutoName(defaultName + " People's Daily", createdDate)).toBe(false);
    });
    it('is false for a user text followed by a time', () => {
        expect(isAutoName('Receipt 17:59:41', createdDate)).toBe(false);
    });
});

describe('getSyncDots', () => {
    it('shows all the colors up to the max', () => {
        expect(getSyncDots(['#111111', '#222222'], 5)).toEqual({ shown: ['#111111', '#222222'], more: 0 });
    });
    it('counts the colors over the max', () => {
        const colors = ['#1', '#2', '#3', '#4', '#5', '#6', '#7'];
        expect(getSyncDots(colors, 5)).toEqual({ shown: colors.slice(0, 5), more: 2 });
    });
    it('has nothing for a document synced nowhere', () => {
        expect(getSyncDots([], 5)).toEqual({ shown: [], more: 0 });
    });
});

describe('getInfoPill', () => {
    it('hides the page count of a single page', () => {
        expect(getInfoPill(1, false)).toEqual({ pages: false, favorite: false, divider: false, visible: false });
    });
    it('shows the page count over one page', () => {
        expect(getInfoPill(6, false)).toEqual({ pages: true, favorite: false, divider: false, visible: true });
    });
    it('shows a lone favorite', () => {
        expect(getInfoPill(1, true)).toEqual({ pages: false, favorite: true, divider: false, visible: true });
    });
    it('splits the page count and the favorite with a divider', () => {
        expect(getInfoPill(3, true)).toEqual({ pages: true, favorite: true, divider: true, visible: true });
    });
});

describe('getTileRadius', () => {
    it('is 18% of the shorter side', () => {
        expect(getTileRadius(100, 141)).toBe(18);
    });
    it('is at least 8', () => {
        expect(getTileRadius(30, 42)).toBe(8);
    });
    it('is at most 28', () => {
        expect(getTileRadius(250, 352)).toBe(28);
    });
});

describe('getSyncedServices', () => {
    const masks = { webdav_pdf: 1 << 6, gdrive_pdf: 1 << 9, folder_pdf: 1 << 4 };
    const defaultColors = { webdav_pdf: '#8293CE', gdrive_pdf: '#FBBC05', folder_pdf: '#4CA49D' };
    const services = [{ type: 'webdav_pdf' }, { type: 'gdrive_pdf', color: '#112233' }, { type: 'folder_pdf' }];

    it('has every service for a document synced everywhere (1)', () => {
        expect(getSyncedServices(1, services, masks, defaultColors)).toEqual([
            { type: 'webdav_pdf', color: '#8293CE' },
            { type: 'gdrive_pdf', color: '#112233' },
            { type: 'folder_pdf', color: '#4CA49D' }
        ]);
    });
    it('has the services whose bit is set', () => {
        expect(getSyncedServices(1 << 6, services, masks, defaultColors)).toEqual([{ type: 'webdav_pdf', color: '#8293CE' }]);
    });
    it('uses the color set on the service over the default one', () => {
        expect(getSyncedServices(1 << 9, services, masks, defaultColors)).toEqual([{ type: 'gdrive_pdf', color: '#112233' }]);
    });
    it('has nothing for a document synced nowhere', () => {
        expect(getSyncedServices(0, services, masks, defaultColors)).toEqual([]);
    });
});
