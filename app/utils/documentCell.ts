import { ApplicationSettings } from '@nativescript/core';
import { DOCUMENT_NAME_FORMAT, SETTINGS_DOCUMENT_NAME_FORMAT } from '~/utils/constants';
import { getFormatedDateForFilename } from '~/utils/utils.common';

/** the default name of a document is its creation date: a cell shows its date instead. Any text added to it is a custom name */
export function isAutoName(name: string | undefined, createdDate: number) {
    return !name || name === getFormatedDateForFilename(createdDate, ApplicationSettings.getString(SETTINGS_DOCUMENT_NAME_FORMAT, DOCUMENT_NAME_FORMAT), false);
}

/** the colors of the sync services of a document: the first `max`, then a count of the others */
export function getSyncDots(colors: string[], max: number) {
    return { shown: colors.slice(0, max), more: Math.max(0, colors.length - max) };
}

/** what the info pill of a tile holds: the page count (over one page) and the favorite, split by a divider */
export function getInfoPill(pageCount: number, favorite: boolean) {
    const pages = pageCount > 1;
    return { pages, favorite, divider: pages && favorite, visible: pages || favorite };
}

/** the radius of a tile from its size: 18% of the shorter side between 8 and 28 */
export function getTileRadius(width: number, height: number) {
    return Math.min(28, Math.max(8, Math.round(0.18 * Math.min(width, height))));
}

export interface SyncedService {
    type: string;
    color: string;
}

/** the sync services a document is on: `synced` is 1 for all of them, else a bit per service type */
export function getSyncedServices(synced: number, services: { type: string; color?: string }[], masks: { [type: string]: number }, defaultColors: { [type: string]: string }): SyncedService[] {
    return services.filter((service) => synced === 1 || (synced & masks[service.type]) !== 0).map((service) => ({ type: service.type, color: service.color || defaultColors[service.type] }));
}
