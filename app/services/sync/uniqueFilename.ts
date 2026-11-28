/**
 * Ensures that if multiple documents produce the same filename on a remote target
 * (e.g. two scans within the same minute using YY-MM-DD_SCAN_HH-mm), a numeric suffix
 * (_001, _002, ...) is appended so existing files of other documents are never overwritten.
 */
export function resolveUniqueFilename(baseName: string, takenNames: Iterable<string>, ext: string = '.pdf'): string {
    const normalizedExt = ext.startsWith('.') ? ext : `.${ext}`;
    const takenSet = new Set(Array.from(takenNames, (n) => n.toLowerCase()));
    const candidateFull = (name: string) => (name.toLowerCase().endsWith(normalizedExt.toLowerCase()) ? name.toLowerCase() : (name + normalizedExt).toLowerCase());
    const stripExt = (name: string) => (name.toLowerCase().endsWith(normalizedExt.toLowerCase()) ? name.slice(0, -normalizedExt.length) : name);

    const cleanBase = stripExt(baseName);
    if (!takenSet.has(candidateFull(cleanBase))) {
        return cleanBase;
    }

    let counter = 1;
    while (counter < 10000) {
        const suffixed = `${cleanBase}_${String(counter).padStart(3, '0')}`;
        if (!takenSet.has(candidateFull(suffixed))) {
            return suffixed;
        }
        counter++;
    }
    return `${cleanBase}_${Date.now()}`;
}
