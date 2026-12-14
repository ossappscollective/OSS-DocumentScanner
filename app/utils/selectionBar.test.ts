import { describe, expect, it } from 'vitest';
import { getSelectionBarStyle } from './selectionBar';

// the monochrome palette of Material You in dark mode: a light container on a dark page
const monochromeDark = { colorBackground: '#141414', colorOnBackground: '#e3e3e3', colorPrimaryContainer: '#d4d4d4', colorOnPrimaryContainer: '#1b1b1b' };
const lightPage = { colorBackground: '#fcfcfc', colorOnBackground: '#1b1b1b', colorPrimaryContainer: '#2e2e2e', colorOnPrimaryContainer: '#f0f0f0' };

describe('getSelectionBarStyle', () => {
    it('puts the on container color and dark status icons on a light container', () => {
        expect(getSelectionBarStyle(true, monochromeDark)).toEqual({ backgroundColor: '#d4d4d4', color: '#1b1b1b', statusBarStyle: 'light' });
    });

    it('puts light status icons on a dark container', () => {
        expect(getSelectionBarStyle(true, lightPage)).toEqual({ backgroundColor: '#2e2e2e', color: '#f0f0f0', statusBarStyle: 'dark' });
    });

    it('leaves the bar to the page and follows the page color when nothing is selected', () => {
        expect(getSelectionBarStyle(false, monochromeDark)).toEqual({ backgroundColor: undefined, color: '#e3e3e3', statusBarStyle: 'dark' });
        expect(getSelectionBarStyle(false, lightPage)).toEqual({ backgroundColor: undefined, color: '#1b1b1b', statusBarStyle: 'light' });
    });

    it('does not throw before the theme colors are known', () => {
        const unknown = { colorBackground: '', colorOnBackground: '', colorPrimaryContainer: '', colorOnPrimaryContainer: '' };
        expect(getSelectionBarStyle(false, unknown).statusBarStyle).toBe('dark');
        expect(getSelectionBarStyle(true, unknown).statusBarStyle).toBe('dark');
    });
});
