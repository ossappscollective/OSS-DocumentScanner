// the width of a character of a bold uppercase text, in sizes of the font: an estimate, the label still shrinks by itself when it is wrong
const CHAR_WIDTH = 0.62;
const SIZE_STEP = 0.5;

/** the words as the lines are broken: after a space or a hyphen */
function getWords(value: string) {
    return value.split(/(?<=[\s-])/).map((word) => word.trim().length);
}

function fits(value: string, size: number, width: number, maxLines: number) {
    const charsPerLine = Math.floor(width / (size * CHAR_WIDTH));
    let lines = 1;
    let used = 0;
    for (const length of getWords(value)) {
        if (length > charsPerLine) {
            return false;
        }
        if (used + length + (used ? 1 : 0) > charsPerLine) {
            lines++;
            used = length;
        } else {
            used += length + (used ? 1 : 0);
        }
    }
    return lines <= maxLines;
}

/**
 * the size of the values which are side by side (the origin and the destination of a trip): the biggest one at which each of them is broken in `maxLines` lines at most between its words.
 * It is the same for all, so that they do not look like they have different sizes
 */
export function getSharedValueSize(values: string[], width: number, maxSize: number, maxLines = 2, minScale = 0.5): number {
    const texts = values.filter(Boolean);
    const minSize = maxSize * minScale;
    for (let size = maxSize; size > minSize; size -= SIZE_STEP) {
        if (texts.every((text) => fits(text, size, width, maxLines))) {
            return size;
        }
    }
    return minSize;
}
