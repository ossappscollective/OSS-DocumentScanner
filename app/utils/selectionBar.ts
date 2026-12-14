import { Color } from '@nativescript/core';

export interface SelectionBarColors {
    colorBackground: string;
    colorOnBackground: string;
    colorPrimaryContainer: string;
    colorOnPrimaryContainer: string;
}

/**
 * The app bar of a screen with a selection turns to `colorPrimaryContainer`: its title and icons
 * (`color`) and the icons of the status bar must follow, `colorOnBackground` is only readable on the page.
 * `backgroundColor` is undefined when nothing is selected: the screen keeps its own.
 */
export function getSelectionBarStyle(selecting: boolean, colors: SelectionBarColors) {
    const backgroundColor = selecting ? colors.colorPrimaryContainer : undefined;
    const barColor = backgroundColor ?? colors.colorBackground;
    return {
        backgroundColor,
        color: selecting ? colors.colorOnPrimaryContainer : colors.colorOnBackground,
        // the theme colors are empty until the root view exists, the native side needs a style anyway
        statusBarStyle: Color.isValid(barColor) && new Color(barColor).isLight() ? ('light' as const) : ('dark' as const)
    };
}
