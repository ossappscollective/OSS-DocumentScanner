/** What a recognizer is trained on. Several languages share one, and a model covers whole scripts */
export type Script =
    | 'latin'
    | 'vietnamese'
    | 'han-s'
    | 'han-t'
    | 'japanese'
    | 'hangul'
    | 'cyrillic'
    | 'arabic'
    | 'devanagari'
    | 'thai'
    | 'tamil'
    | 'telugu'
    | 'greek'
    | 'hebrew'
    | 'gurmukhi'
    | 'bengali'
    | 'tifinagh'
    | 'other';

type LanguageRow = [id: string, tesseract: string, script: Script, otherTesseractNames?: string[]];

/**
 * The canonical id is the ISO 639-1 code (ISO 639-3 when there is none), plus the script where it changes what is read:
 * zh-Hans, zh-Hant, sr-Latn, az-Cyrl, uz-Cyrl. The Tesseract name is '' when there is no traineddata for it.
 */
const ROWS: LanguageRow[] = [
    ['af', 'afr', 'latin'],
    ['am', 'amh', 'other'],
    ['ar', 'ara', 'arabic'],
    ['as', 'asm', 'bengali'],
    ['az', 'aze', 'latin'],
    ['az-Cyrl', 'aze_cyrl', 'cyrillic'],
    ['be', 'bel', 'cyrillic'],
    ['bg', 'bul', 'cyrillic'],
    ['bn', 'ben', 'bengali'],
    ['bo', 'bod', 'other'],
    ['bs', 'bos', 'latin'],
    ['ca', 'cat', 'latin'],
    ['ceb', 'ceb', 'latin'],
    ['chr', 'chr', 'other'],
    ['co', 'cos', 'latin'],
    ['cs', 'ces', 'latin'],
    ['cy', 'cym', 'latin'],
    ['da', 'dan', 'latin', ['dan_frak']],
    ['de', 'deu', 'latin', ['deu_frak', 'frk']],
    ['dv', 'div', 'other'],
    ['dz', 'dzo', 'other'],
    ['el', 'ell', 'greek'],
    ['en', 'eng', 'latin', ['enm']],
    ['eo', 'epo', 'latin'],
    ['es', 'spa', 'latin', ['spa_old']],
    ['et', 'est', 'latin'],
    ['eu', 'eus', 'latin'],
    ['fa', 'fas', 'arabic'],
    ['fi', 'fin', 'latin'],
    ['fil', 'fil', 'latin'],
    ['fo', 'fao', 'latin'],
    ['fr', 'fra', 'latin', ['frm']],
    ['fy', 'fry', 'latin'],
    ['ga', 'gle', 'latin'],
    ['gd', 'gla', 'latin'],
    ['gl', 'glg', 'latin'],
    ['gu', 'guj', 'other'],
    ['he', 'heb', 'hebrew'],
    ['hi', 'hin', 'devanagari'],
    ['hr', 'hrv', 'latin'],
    ['ht', 'hat', 'latin'],
    ['hu', 'hun', 'latin'],
    ['hy', 'hye', 'other'],
    ['id', 'ind', 'latin'],
    ['is', 'isl', 'latin'],
    ['it', 'ita', 'latin', ['ita_old']],
    ['iu', 'iku', 'other'],
    ['ja', 'jpn', 'japanese', ['jpn_vert']],
    ['jv', 'jav', 'latin'],
    ['ka', 'kat', 'other', ['kat_old']],
    ['kab', '', 'latin'],
    ['kk', 'kaz', 'cyrillic'],
    ['km', 'khm', 'other'],
    ['kn', 'kan', 'other'],
    ['ko', 'kor', 'hangul', ['kor_vert']],
    ['ku', 'kmr', 'latin'],
    ['ky', 'kir', 'cyrillic'],
    ['la', 'lat', 'latin'],
    ['lb', 'ltz', 'latin'],
    ['lo', 'lao', 'other'],
    ['lt', 'lit', 'latin'],
    ['lv', 'lav', 'latin'],
    ['mi', 'mri', 'latin'],
    ['mk', 'mkd', 'cyrillic'],
    ['ml', 'mal', 'other'],
    ['mn', 'mon', 'cyrillic'],
    ['mr', 'mar', 'devanagari'],
    ['ms', 'msa', 'latin'],
    ['mt', 'mlt', 'latin'],
    ['my', 'mya', 'other'],
    ['nb', 'nor', 'latin'],
    ['ne', 'nep', 'devanagari'],
    ['nl', 'nld', 'latin'],
    ['nn', '', 'latin'],
    ['oc', 'oci', 'latin'],
    ['or', 'ori', 'other'],
    ['pa', 'pan', 'gurmukhi'],
    ['pl', 'pol', 'latin'],
    ['ps', 'pus', 'arabic'],
    ['pt', 'por', 'latin'],
    ['qu', 'que', 'latin'],
    ['ro', 'ron', 'latin'],
    ['ru', 'rus', 'cyrillic'],
    ['sa', 'san', 'devanagari'],
    ['sd', 'snd', 'arabic'],
    ['si', 'sin', 'other'],
    ['sk', 'slk', 'latin', ['slk_frak']],
    ['sl', 'slv', 'latin'],
    ['sq', 'sqi', 'latin'],
    ['sr', 'srp', 'cyrillic'],
    ['sr-Latn', 'srp_latn', 'latin'],
    ['su', 'sun', 'latin'],
    ['sv', 'swe', 'latin'],
    ['sw', 'swa', 'latin'],
    ['syr', 'syr', 'other'],
    ['ta', 'tam', 'tamil'],
    ['te', 'tel', 'telugu'],
    ['tg', 'tgk', 'cyrillic'],
    ['th', 'tha', 'thai'],
    ['ti', 'tir', 'other'],
    ['tl', 'tgl', 'latin'],
    ['to', 'ton', 'latin'],
    ['tr', 'tur', 'latin'],
    ['tt', 'tat', 'cyrillic'],
    ['ug', 'uig', 'arabic'],
    ['uk', 'ukr', 'cyrillic'],
    ['ur', 'urd', 'arabic'],
    ['uz', 'uzb', 'latin'],
    ['uz-Cyrl', 'uzb_cyrl', 'cyrillic'],
    ['vi', 'vie', 'vietnamese'],
    ['yi', 'yid', 'hebrew'],
    ['yo', 'yor', 'latin'],
    ['yue', '', 'han-t'],
    ['zgh', '', 'tifinagh'],
    ['zh-Hans', 'chi_sim', 'han-s', ['chi_sim_vert']],
    ['zh-Hant', 'chi_tra', 'han-t', ['chi_tra_vert']]
];

const LANGUAGES = new Map(ROWS.map((row) => [row[0], row]));

/** the old, the 3 letters and the alternative codes that are not the Tesseract name of a language */
const ALIASES: Record<string, string> = {
    ars: 'ar',
    in: 'id',
    iw: 'he',
    ji: 'yi',
    kur: 'ku',
    nno: 'nn',
    nob: 'nb',
    no: 'nb',
    zho: 'zh'
};

const BY_CODE = new Map<string, string>(Object.entries(ALIASES));
for (const [id, tesseract, , others = []] of ROWS) {
    for (const code of [tesseract, ...others]) {
        if (code) {
            BY_CODE.set(code, id);
        }
    }
}

const TRADITIONAL_REGIONS = new Set(['TW', 'HK', 'MO']);

/** `fr`, `fr-FR`, `pt_BR`, `zh_TW`, `fra`, `chi_sim`... to the canonical id. An unknown language is kept as its primary subtag */
export function normalizeLanguage(input: string): string {
    const tag = input.trim();
    if (!tag) {
        return '';
    }
    const code = BY_CODE.get(tag.toLowerCase());
    if (code) {
        return code === 'zh' ? 'zh-Hans' : code;
    }
    const [primary, ...subtags] = tag.split(/[-_]/);
    const base = BY_CODE.get(primary.toLowerCase()) ?? primary.toLowerCase();
    const script = subtags.find((subtag) => /^[a-z]{4}$/i.test(subtag));
    const region = subtags.find((subtag) => /^([a-z]{2}|\d{3})$/i.test(subtag));
    const scriptName = script ? script[0].toUpperCase() + script.slice(1).toLowerCase() : '';
    if (base === 'zh') {
        return scriptName === 'Hant' || (!scriptName && region && TRADITIONAL_REGIONS.has(region.toUpperCase())) ? 'zh-Hant' : 'zh-Hans';
    }
    const withScript = `${base}-${scriptName}`;
    return scriptName && LANGUAGES.has(withScript) ? withScript : base;
}

/** canonical ids, without the empty ones and the duplicates */
export function normalizeLanguages(inputs: string[]): string[] {
    return [...new Set(inputs.map(normalizeLanguage).filter(Boolean))];
}

/** false for what is not a language of the catalog (osd, equ...) */
export function isKnownLanguage(id: string): boolean {
    return LANGUAGES.has(id);
}

/** the canonical ids of all the languages of the catalog */
export function allLanguages(): string[] {
    return ROWS.map(([id]) => id);
}

export function languageScript(id: string): Script {
    return LANGUAGES.get(id)?.[2] ?? 'other';
}

/** the name of the Tesseract traineddata of a language, undefined when Tesseract has none */
export function tesseractCode(id: string): string | undefined {
    return LANGUAGES.get(id)?.[1] || undefined;
}
