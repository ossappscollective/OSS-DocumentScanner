import manifest from 'plugin-mnn/models/manifest.json';
import { languageScript } from '../../languages';
import type { Script } from '../../languages';

/** where plugin-mnn/scripts/fetch-models.sh downloads from: the file paths of the manifest are relative to it */
export const MODEL_BASE_URL: string = manifest.baseUrl;

export interface ModelFile {
    name: string;
    /** relative to the base URL */
    path: string;
    bytes: number;
}

/** something the store installs: a detector or a recognizer with its dictionary. The id is the one of plugin-mnn/models/manifest.json */
export interface ModelEntry {
    id: string;
    kind: 'det' | 'rec';
    /** the ids that must be installed for this one to be usable */
    requires: string[];
    /** the dictionary first, the model last: a model file without its dictionary is never there */
    files: ModelFile[];
    /** the size of the files of this entry, not of the ones it requires */
    bytes: number;
}

/** a recognizer, with the detector it is used with */
export interface Recognizer {
    id: string;
    /** what to show of it: the scripts it reads and its size */
    name: string;
    det: string;
    /** the scripts it reads well */
    good: Script[];
    /** the scripts it reads, with a loss that is measured */
    fair: Script[];
}

const V5_DET = 'ch_PP-OCRv5_det_mobile';

/**
 * v6 tiny is the default. The v6 dictionary has no usable Greek, and misses the stacked diacritics of Vietnamese (tiny reads 76% of the
 * letters, small 83%): Tesseract is better there. Tiny reads about 90% of the traditional characters, tiny cannot read Japanese (44% line CER).
 * The v5 recognizers are one per script, with the shared v5 detector.
 */
export const RECOGNIZERS: Recognizer[] = [
    { id: 'multi_PP-OCRv6_rec_tiny', name: 'Latin and Chinese (tiny)', det: 'multi_PP-OCRv6_det_tiny', good: ['latin', 'han-s'], fair: ['han-t', 'vietnamese'] },
    { id: 'multi_PP-OCRv6_rec_small', name: 'Latin, Chinese and Japanese (small)', det: 'multi_PP-OCRv6_det_small', good: ['latin', 'han-s', 'han-t', 'japanese'], fair: ['vietnamese'] },
    { id: 'korean_PP-OCRv5_rec_mobile', name: 'Korean', det: V5_DET, good: ['hangul'], fair: [] },
    { id: 'cyrillic_PP-OCRv5_rec_mobile', name: 'Cyrillic', det: V5_DET, good: ['cyrillic'], fair: [] },
    { id: 'arabic_PP-OCRv5_rec_mobile', name: 'Arabic and Persian', det: V5_DET, good: ['arabic'], fair: [] },
    { id: 'devanagari_PP-OCRv5_rec_mobile', name: 'Devanagari', det: V5_DET, good: ['devanagari'], fair: [] },
    { id: 'th_PP-OCRv5_rec_mobile', name: 'Thai', det: V5_DET, good: ['thai'], fair: [] },
    { id: 'ta_PP-OCRv5_rec_mobile', name: 'Tamil', det: V5_DET, good: ['tamil'], fair: [] },
    { id: 'te_PP-OCRv5_rec_mobile', name: 'Telugu', det: V5_DET, good: ['telugu'], fair: [] },
    { id: 'el_PP-OCRv5_rec_mobile', name: 'Greek', det: V5_DET, good: ['greek'], fair: [] }
];

/** the recognizer to start with, and the one proposed first */
export const DEFAULT_MODEL = RECOGNIZERS[0].id;

/** the size of the .mnn files, the manifest only has the one of the dictionaries */
const MNN_BYTES: Record<string, number> = {
    'ch_PP-OCRv5_det_mobile': 4739056,
    'multi_PP-OCRv6_det_tiny': 1745176,
    'multi_PP-OCRv6_det_small': 9845608,
    'multi_PP-OCRv6_rec_tiny': 4461484,
    'multi_PP-OCRv6_rec_small': 21184180,
    'korean_PP-OCRv5_rec_mobile': 13440256,
    'cyrillic_PP-OCRv5_rec_mobile': 8025608,
    'arabic_PP-OCRv5_rec_mobile': 7975344,
    'devanagari_PP-OCRv5_rec_mobile': 7898148,
    'th_PP-OCRv5_rec_mobile': 7866808,
    'ta_PP-OCRv5_rec_mobile': 7861440,
    'te_PP-OCRv5_rec_mobile': 7874616,
    'el_PP-OCRv5_rec_mobile': 7783864
};

function fileName(path: string) {
    return path.slice(path.lastIndexOf('/') + 1);
}

function buildEntry(id: string): ModelEntry {
    const spec = Object.entries(manifest.models).find(([name]) => name === id)?.[1];
    const bytes = MNN_BYTES[id];
    if (!spec || bytes === undefined) {
        throw new Error(`model ${id} is not in plugin-mnn/models/manifest.json or has no size`);
    }
    const files: ModelFile[] = [];
    if ('dict' in spec) {
        files.push({ name: fileName(spec.dict.path), path: spec.dict.path, bytes: spec.dict.bytes });
    }
    files.push({ name: fileName(spec.path), path: spec.path, bytes });
    const recognizer = RECOGNIZERS.find((candidate) => candidate.id === id);
    return {
        id,
        kind: spec.kind === 'det' ? 'det' : 'rec',
        requires: recognizer ? [recognizer.det] : [],
        files,
        bytes: files.reduce((sum, file) => sum + file.bytes, 0)
    };
}

const ENTRIES = new Map<string, ModelEntry>();
for (const recognizer of RECOGNIZERS) {
    for (const id of [recognizer.det, recognizer.id]) {
        if (!ENTRIES.has(id)) {
            ENTRIES.set(id, buildEntry(id));
        }
    }
}

export const MODEL_ENTRIES: ModelEntry[] = [...ENTRIES.values()];

export function modelEntry(id: string): ModelEntry | undefined {
    return ENTRIES.get(id);
}

export function recognizer(id: string): Recognizer | undefined {
    return RECOGNIZERS.find((candidate) => candidate.id === id);
}

/** how well a recognizer reads a script, undefined when it does not */
export function coverage(model: Recognizer, script: Script): 'good' | 'fair' | undefined {
    if (model.good.includes(script)) {
        return 'good';
    }
    return model.fair.includes(script) ? 'fair' : undefined;
}

/** the installed recognizers and the detectors they come with */
export function withRequirements(installedModels: readonly string[]): Set<string> {
    return new Set(installedModels.flatMap((id) => [id, ...(ENTRIES.get(id)?.requires ?? [])]));
}

/** the bytes to download for a recognizer: its files, and its detector unless it is in `installed` (see withRequirements) */
export function downloadBytes(id: string, installed: ReadonlySet<string> = new Set()): number {
    const entry = ENTRIES.get(id);
    if (!entry || installed.has(id)) {
        return 0;
    }
    return entry.bytes + entry.requires.reduce((sum, required) => sum + downloadBytes(required, installed), 0);
}

/** fast: the smallest model that reads the language, accurate: the biggest one (v6 small reads Latin better than v6 tiny) */
export type Quality = 'fast' | 'accurate';

/** the `cost` of chooseModels: among models reading as many languages, the cheapest for fast, the biggest for accurate */
export function qualityCost(quality: Quality, cost: (model: string) => number = (model) => modelEntry(model)?.bytes ?? 0) {
    return quality === 'accurate' ? (model: string) => -cost(model) : cost;
}

/** no recognizer reads the script well with more weights than this one */
export function isMostAccurate(id: string, script: Script) {
    const bytes = modelEntry(id)?.bytes ?? 0;
    return !RECOGNIZERS.some((other) => coverage(other, script) === 'good' && (modelEntry(other.id)?.bytes ?? 0) > bytes);
}

export interface ModelPick {
    model: string;
    languages: string[];
}

/**
 * The smallest set of the `available` recognizers that reads the languages: the one reading the most languages well first, the one with
 * the lowest `cost` among equals. What no recognizer reads well is read by the one reading it with a loss, if there is one.
 */
export function chooseModels(languages: string[], available: readonly string[], cost: (model: string) => number = (model) => modelEntry(model)?.bytes ?? 0) {
    const picks: ModelPick[] = [];
    let remaining = languages;
    for (const level of ['good', 'fair'] as const) {
        while (remaining.length) {
            let best: ModelPick | undefined;
            for (const id of available) {
                const model = recognizer(id);
                const covered = model ? remaining.filter((language) => coverage(model, languageScript(language)) === level) : [];
                if (covered.length && (!best || covered.length > best.languages.length || (covered.length === best.languages.length && cost(id) < cost(best.model)))) {
                    best = { model: id, languages: covered };
                }
            }
            if (!best) {
                break;
            }
            const taken = best;
            picks.push(taken);
            remaining = remaining.filter((language) => !taken.languages.includes(language));
        }
    }
    return { picks, uncovered: remaining };
}

export const ALL_RECOGNIZERS: string[] = RECOGNIZERS.map((model) => model.id);

export interface ModelProposal {
    /** the recognizer id of plugin-mnn/models/manifest.json */
    id: string;
    /** what is downloaded: its files and its detector if it is not installed yet, and not counted in an other proposal */
    bytes: number;
    /** the canonical ids of the asked languages it reads */
    languages: string[];
    /** default: the model of the Latin and simplified Chinese, script: the one that reads the script, accuracy: reads better than an installed one */
    reason: 'default' | 'script' | 'accuracy';
}
