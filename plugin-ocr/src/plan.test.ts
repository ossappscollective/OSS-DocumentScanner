import { describe, expect, it } from 'vitest';
import { TesseractEngine } from './engines/tesseract/engine';
import { languagesToSelect, planOcr, proposeOcr, suggestAfterEmptyResult } from './plan';
import { createTestEngines } from './testing';
import type { TestEnvironment } from './testing';
import { AFFINITY } from './types';
import type { OcrEngine } from './types';

const TINY = 'multi_PP-OCRv6_rec_tiny';
const SMALL = 'multi_PP-OCRv6_rec_small';
const CYRILLIC = 'cyrillic_PP-OCRv5_rec_mobile';
const KOREAN = 'korean_PP-OCRv5_rec_mobile';
const ARABIC = 'arabic_PP-OCRv5_rec_mobile';

type Input = TestEnvironment & { languages?: string[] };

function plan({ languages = [], ...environment }: Input) {
    return planOcr(createTestEngines(environment), languages);
}

function proposeModels({ languages = [], ...environment }: Input) {
    return proposeOcr(createTestEngines(environment), languages);
}

describe('planOcr on Android', () => {
    it('reads Latin languages with the default model', () => {
        const result = plan({ languages: ['fr-FR', 'en'], installedModels: [TINY] });
        expect(result.rounds).toEqual([[{ engine: 'mnn', languages: ['fr', 'en'], codes: [], model: TINY }]]);
        expect(result.proposals.models).toEqual([]);
        expect(result.unsupported).toEqual([]);
    });

    it('falls back on Tesseract in a second round, and proposes the model that is not there', () => {
        const result = plan({ languages: ['fr'], tesseractData: ['fra', 'eng'] });
        expect(result.rounds).toEqual([[{ engine: 'tesseract', languages: ['fr'], codes: ['fra'] }]]);
        expect(result.proposals.models.map((model) => model.id)).toEqual([TINY]);
        const both = plan({ languages: ['fr'], installedModels: [TINY], tesseractData: ['fra'] });
        expect(both.rounds.map((round) => round.map((attempt) => attempt.engine))).toEqual([['mnn'], ['tesseract']]);
    });

    it('has no round when nothing can read the language, and proposes what to download', () => {
        const result = plan({ languages: ['ja'], installedModels: [TINY] });
        expect(result.rounds).toEqual([]);
        expect(result.proposals.models.map((model) => model.id)).toEqual([SMALL]);
    });

    it('reads English and Vietnamese with one run of the model while the traineddata of Vietnamese is not there', () => {
        const result = plan({ languages: ['en', 'vi'], installedModels: [TINY] });
        expect(result.rounds).toEqual([[{ engine: 'mnn', languages: ['en', 'vi'], codes: [], model: TINY }]]);
        expect(result.proposals.tessdata.map((data) => data.name)).toEqual(['vie']);
    });

    it('adds Tesseract, which wins on the same spot, for Vietnamese when its traineddata is there', () => {
        const result = plan({ languages: ['en', 'vi'], installedModels: [TINY], tesseractData: ['vie'] });
        expect(result.rounds).toEqual([
            [
                { engine: 'mnn', languages: ['en'], codes: [], model: TINY },
                { engine: 'tesseract', languages: ['vi'], codes: ['vie'], preferred: true }
            ]
        ]);
    });

    it('reads Latin with the small model when the quality is accurate', () => {
        const result = plan({ languages: ['en'], installedModels: [TINY, SMALL], quality: 'accurate' });
        expect(result.rounds).toEqual([[{ engine: 'mnn', languages: ['en'], codes: [], model: SMALL }]]);
        expect(plan({ languages: ['en'], installedModels: [TINY, SMALL] }).rounds[0][0].model).toBe(TINY);
    });

    it('reads with the tiny model until the small one is there, and proposes it', () => {
        const result = plan({ languages: ['en'], installedModels: [TINY], quality: 'accurate' });
        expect(result.rounds[0][0].model).toBe(TINY);
        expect(result.proposals.models.map((model) => model.id)).toEqual([SMALL]);
    });

    it('reads Latin and Japanese with the one small model', () => {
        const result = plan({ languages: ['en', 'ja'], installedModels: [TINY, SMALL] });
        expect(result.rounds).toEqual([[{ engine: 'mnn', languages: ['en', 'ja'], codes: [], model: SMALL }]]);
    });

    it('prefers the smaller model when both read the languages', () => {
        const result = plan({ languages: ['fr', 'en'], installedModels: [SMALL, TINY] });
        expect(result.rounds[0]).toEqual([{ engine: 'mnn', languages: ['fr', 'en'], codes: [], model: TINY }]);
    });

    it('uses the tiny model for traditional Chinese when it is the only one, and small when it is there', () => {
        expect(plan({ languages: ['zh-TW'], installedModels: [TINY] }).rounds[0][0].model).toBe(TINY);
        expect(plan({ languages: ['zh-TW'], installedModels: [TINY, SMALL] }).rounds[0][0].model).toBe(SMALL);
    });

    it('runs one attempt per script, in the same round', () => {
        const result = plan({ languages: ['ja', 'ru', 'fr', 'ko'], installedModels: [TINY, SMALL, CYRILLIC, KOREAN] });
        expect(result.rounds).toEqual([
            [
                { engine: 'mnn', languages: ['ja', 'fr'], codes: [], model: SMALL },
                { engine: 'mnn', languages: ['ru'], codes: [], model: CYRILLIC },
                { engine: 'mnn', languages: ['ko'], codes: [], model: KOREAN }
            ]
        ]);
    });

    it('reads Arabic with Tesseract first, with the model as a loss only when the data is not there', () => {
        const withData = plan({ languages: ['ar'], installedModels: [ARABIC], tesseractData: ['ara'] });
        expect(withData.rounds).toEqual([[{ engine: 'tesseract', languages: ['ar'], codes: ['ara'] }]]);
        const withoutData = plan({ languages: ['ar'], installedModels: [ARABIC] });
        expect(withoutData.rounds).toEqual([[{ engine: 'mnn', languages: ['ar'], codes: [], model: ARABIC }]]);
    });

    it('reads Vietnamese with Tesseract first, with the model as a loss only when the data is not there', () => {
        const withData = plan({ languages: ['vi'], installedModels: [TINY], tesseractData: ['vie'] });
        expect(withData.rounds).toEqual([[{ engine: 'tesseract', languages: ['vi'], codes: ['vie'] }]]);
        const withoutData = plan({ languages: ['vi'], installedModels: [TINY] });
        expect(withoutData.rounds).toEqual([[{ engine: 'mnn', languages: ['vi'], codes: [], model: TINY }]]);
        expect(withoutData.proposals.tessdata.map((data) => data.name)).toEqual(['vie']);
    });

    it('reads Hebrew with Tesseract only, in one round', () => {
        const result = plan({ languages: ['iw'], installedModels: [TINY], tesseractData: ['heb'] });
        expect(result.rounds).toEqual([[{ engine: 'tesseract', languages: ['he'], codes: ['heb'] }]]);
        expect(plan({ languages: ['he'] }).proposals.tessdata.map((data) => data.name)).toEqual(['heb']);
    });

    it('mixes a model and Tesseract in one round', () => {
        const result = plan({ languages: ['fr', 'he'], installedModels: [TINY], tesseractData: ['heb'] });
        expect(result.rounds[0]).toEqual([
            { engine: 'mnn', languages: ['fr'], codes: [], model: TINY },
            { engine: 'tesseract', languages: ['he'], codes: ['heb'] }
        ]);
    });

    it('reports the languages nothing reads', () => {
        const result = plan({ languages: ['fr', 'zgh'], installedModels: [TINY] });
        expect(result.unsupported).toEqual(['zgh']);
        expect(result.rounds).toEqual([[{ engine: 'mnn', languages: ['fr'], codes: [], model: TINY }]]);
    });

    it('uses the best installed model when the language is not known', () => {
        expect(plan({ languages: [], installedModels: [SMALL, TINY] }).rounds).toEqual([[{ engine: 'mnn', languages: [], codes: [], model: TINY }]]);
        expect(plan({ languages: [], installedModels: [CYRILLIC] }).rounds).toEqual([]);
    });
});

describe('planOcr on iOS', () => {
    const visionLanguages = ['en-US', 'fr-FR', 'zh-Hans', 'zh-Hant', 'ko-KR', 'ja-JP', 'ru-RU', 'vi-VT', 'ar-SA', 'ars-SA'];
    const ios = (input: Input) => plan({ visionLanguages, ...input });
    // when Vision finds nothing with the languages of the user, it is asked to detect the language
    const DETECT = [{ engine: 'vision', languages: [], codes: [] }];

    it('reads with Vision when it supports all the languages, then with the models', () => {
        const result = ios({ languages: ['fr', 'en-GB', 'ru'], installedModels: [TINY, CYRILLIC] });
        expect(result.rounds).toEqual([
            [{ engine: 'vision', languages: ['fr', 'en', 'ru'], codes: ['fr-FR', 'en-US', 'ru-RU'] }],
            DETECT,
            [
                { engine: 'mnn', languages: ['fr', 'en'], codes: [], model: TINY },
                { engine: 'mnn', languages: ['ru'], codes: [], model: CYRILLIC }
            ]
        ]);
        expect(result.proposals.models).toEqual([]);
    });

    it('needs no model download for what Vision reads', () => {
        const result = ios({ languages: ['ja', 'ko', 'ru'], installedModels: [] });
        expect(result.rounds).toEqual([[{ engine: 'vision', languages: ['ja', 'ko', 'ru'], codes: ['ja-JP', 'ko-KR', 'ru-RU'] }], DETECT]);
        expect(result.proposals).toEqual({ models: [], tessdata: [], unsupported: [], totalBytes: 0 });
    });

    it('detects the language when it is not known', () => {
        const result = ios({ languages: [], installedModels: [SMALL, TINY] });
        expect(result.rounds).toEqual([[{ engine: 'vision', languages: [], codes: [] }], [{ engine: 'mnn', languages: [], codes: [], model: TINY }]]);
    });

    it('reads what Vision supports with it and the rest with the other engines, then everything with the models', () => {
        const result = ios({ languages: ['fr', 'he'], installedModels: [TINY], tesseractData: ['heb'] });
        expect(result.rounds).toEqual([
            [
                { engine: 'vision', languages: ['fr'], codes: ['fr-FR'] },
                { engine: 'tesseract', languages: ['he'], codes: ['heb'] }
            ],
            DETECT,
            [
                { engine: 'mnn', languages: ['fr'], codes: [], model: TINY },
                { engine: 'tesseract', languages: ['he'], codes: ['heb'] }
            ]
        ]);
    });

    it('skips Vision when it supports none of the languages', () => {
        const result = ios({ languages: ['he'], tesseractData: ['heb'] });
        expect(result.rounds).toEqual([[{ engine: 'tesseract', languages: ['he'], codes: ['heb'] }]]);
    });

    it('falls back on the Arabic traineddata when Vision finds nothing', () => {
        const result = ios({ languages: ['ar'], tesseractData: ['ara'] });
        expect(result.rounds).toEqual([[{ engine: 'vision', languages: ['ar'], codes: ['ar-SA'] }], DETECT, [{ engine: 'tesseract', languages: ['ar'], codes: ['ara'] }]]);
    });

    it('falls back on the Vietnamese traineddata when Vision finds nothing', () => {
        const result = ios({ languages: ['vi'], tesseractData: ['vie'] });
        expect(result.rounds).toEqual([[{ engine: 'vision', languages: ['vi'], codes: ['vi-VT'] }], DETECT, [{ engine: 'tesseract', languages: ['vi'], codes: ['vie'] }]]);
    });

    it('uses the models for a language an older iOS does not read', () => {
        const result = ios({ languages: ['ko'], visionLanguages: ['en-US'], installedModels: [KOREAN] });
        expect(result.rounds).toEqual([[{ engine: 'mnn', languages: ['ko'], codes: [], model: KOREAN }]]);
    });

    it('does not detect the language when Vision reads none of the languages the user chose', () => {
        const result = ios({ languages: ['he'], tesseractData: ['heb'] });
        expect(result.rounds).not.toContainEqual(DETECT);
    });
});


// rec + dictionary + detector, in bytes
const TINY_BYTES = 4461484 + 27156 + 1745176;
const CYRILLIC_BYTES = 8025608 + 2781 + 4739056;

describe('proposeModels with an accurate quality', () => {
    it('proposes the small model for Latin languages, for its accuracy', () => {
        const proposals = proposeModels({ languages: ['en'], installedModels: [], quality: 'accurate' });
        expect(proposals.models.map((model) => ({ id: model.id, reason: model.reason }))).toEqual([{ id: SMALL, reason: 'accuracy' }]);
    });

    it('proposes the small model when only the tiny one is installed', () => {
        const proposals = proposeModels({ languages: ['en'], installedModels: [TINY], quality: 'accurate' });
        expect(proposals.models.map((model) => model.id)).toEqual([SMALL]);
        expect(proposeModels({ languages: ['en'], installedModels: [TINY] }).models).toEqual([]);
    });

    it('proposes nothing when the small model is installed', () => {
        expect(proposeModels({ languages: ['en', 'ja'], installedModels: [SMALL], quality: 'accurate' }).models).toEqual([]);
    });

    it('still proposes the only model of a script', () => {
        const proposals = proposeModels({ languages: ['ko'], installedModels: [TINY], quality: 'accurate' });
        expect(proposals.models.map((model) => ({ id: model.id, reason: model.reason }))).toEqual([{ id: KOREAN, reason: 'script' }]);
    });
});

describe('proposeModels', () => {
    it('proposes the default model for Latin languages, once', () => {
        const proposals = proposeModels({ languages: ['fr-FR', 'en', 'de'], installedModels: [] });
        expect(proposals.models).toEqual([{ id: TINY, bytes: TINY_BYTES, languages: ['fr', 'en', 'de'], reason: 'default' }]);
        expect(proposals.totalBytes).toBe(TINY_BYTES);
        expect(proposals.tessdata).toEqual([]);
        expect(proposals.unsupported).toEqual([]);
    });

    it('proposes the small model alone when it reads all the languages', () => {
        const proposals = proposeModels({ languages: ['fr', 'ja', 'zh-Hant'], installedModels: [] });
        expect(proposals.models.map((model) => model.id)).toEqual([SMALL]);
        expect(proposals.models[0].languages).toEqual(['fr', 'ja', 'zh-Hant']);
        expect(proposals.models[0].reason).toBe('script');
    });

    it('proposes the model of a script, whatever the Latin one installed', () => {
        const proposals = proposeModels({ languages: ['fr', 'ru', 'uk', 'bg'], installedModels: [TINY] });
        expect(proposals.models).toEqual([{ id: CYRILLIC, bytes: CYRILLIC_BYTES, languages: ['ru', 'uk', 'bg'], reason: 'script' }]);
    });

    it('proposes a better model for traditional Chinese when only tiny is installed', () => {
        const proposals = proposeModels({ languages: ['zh-TW'], installedModels: [TINY] });
        expect(proposals.models.map((model) => [model.id, model.reason])).toEqual([[SMALL, 'accuracy']]);
    });

    it('proposes nothing for the languages an installed model reads', () => {
        expect(proposeModels({ languages: ['fr', 'ja', 'zh-Hant'], installedModels: [SMALL] }).models).toEqual([]);
        expect(proposeModels({ languages: ['zh-CN', 'en'], installedModels: [TINY] }).models).toEqual([]);
    });

    it('counts a shared detector once', () => {
        const proposals = proposeModels({ languages: ['ru', 'ko'], installedModels: [] });
        expect(proposals.models.map((model) => model.id)).toEqual([CYRILLIC, KOREAN]);
        const [cyrillic, korean] = proposals.models;
        expect(cyrillic.bytes).toBe(CYRILLIC_BYTES);
        expect(korean.bytes).toBe(13440256 + 47451);
        expect(proposals.totalBytes).toBe(cyrillic.bytes + korean.bytes);
    });

    it('does not count the detector of an installed model', () => {
        const proposals = proposeModels({ languages: ['fa'], installedModels: [CYRILLIC] });
        expect(proposals.models).toEqual([{ id: ARABIC, bytes: 7975344 + 2369, languages: ['fa'], reason: 'script' }]);
    });

    it('never proposes what Vision reads', () => {
        const visionLanguages = ['en-US', 'fr-FR', 'ru-RU', 'ja-JP', 'vi-VT'];
        const proposals = proposeModels({ languages: ['fr', 'ru', 'ja', 'vi', 'el'], installedModels: [], visionLanguages });
        expect(proposals.models.map((model) => model.id)).toEqual(['el_PP-OCRv5_rec_mobile']);
        expect(proposals.tessdata).toEqual([]);
    });

    it('proposes Tesseract for Vietnamese, unless its data is there', () => {
        const proposals = proposeModels({ languages: ['vi'], installedModels: [TINY] });
        expect(proposals.models).toEqual([]);
        expect(proposals.tessdata).toEqual([{ name: 'vie', languages: ['vi'], reason: 'better' }]);
        expect(proposeModels({ languages: ['vi'], installedModels: [], tesseractData: ['vie'] }).tessdata).toEqual([]);
    });

    it('proposes Tesseract for Arabic, unless its data is there', () => {
        const proposals = proposeModels({ languages: ['ar-IQ'], installedModels: [ARABIC] });
        expect(proposals.models).toEqual([]);
        expect(proposals.tessdata).toEqual([{ name: 'ara', languages: ['ar'], reason: 'better' }]);
        expect(proposeModels({ languages: ['ar'], installedModels: [], tesseractData: ['ara'] }).tessdata).toEqual([]);
    });

    it('proposes Tesseract for the languages without a model, and reports the ones nothing reads', () => {
        const proposals = proposeModels({ languages: ['he', 'pa', 'zgh'], installedModels: [], tesseractData: ['pan'] });
        expect(proposals.tessdata).toEqual([{ name: 'heb', languages: ['he'], reason: 'only' }]);
        expect(proposals.unsupported).toEqual(['zgh']);
    });

    it('proposes nothing for the unknown languages', () => {
        const proposals = proposeModels({ languages: [], installedModels: [] });
        expect(proposals).toEqual({ models: [], tessdata: [], unsupported: [], totalBytes: 0 });
    });
});

describe('suggestAfterEmptyResult', () => {
    const suggest = ({ languages = [], ...environment }: Input, width = 3000, height = 4000) => suggestAfterEmptyResult(createTestEngines(environment), languages, width, height);

    it('proposes the model of the languages that may be on a large image with no text', () => {
        const suggestion = suggest({ languages: ['ru'], installedModels: [TINY] });
        expect(suggestion?.models.map((model) => model.id)).toEqual([CYRILLIC]);
    });

    it('says nothing for a small image: there may be no text', () => {
        expect(suggest({ languages: ['ru'], installedModels: [TINY] }, 300, 200)).toBeUndefined();
    });

    it('says nothing when everything is installed', () => {
        expect(suggest({ languages: ['fr'], installedModels: [TINY] })).toBeUndefined();
    });

    it('proposes the model that reads the most when the language is not known', () => {
        expect(suggest({ languages: [], installedModels: [TINY] })?.models.map((model) => model.id)).toEqual([SMALL]);
        expect(suggest({ languages: [], installedModels: [SMALL] })).toBeUndefined();
    });

    it('proposes the traineddata when there is no model', () => {
        const suggestion = suggest({ languages: ['he'], installedModels: [TINY] });
        expect(suggestion?.tessdata.map((data) => data.name)).toEqual(['heb']);
    });
});

describe('TesseractEngine.isDataUseful', () => {
    const engines = createTestEngines();
    const isDataUseful = (name: string) => engines.find((engine) => engine instanceof TesseractEngine)?.isDataUseful(name, engines);

    it('keeps the traineddata of the languages no MNN model reads', () => {
        for (const name of ['heb', 'pan', 'ben']) {
            expect(isDataUseful(name), name).toBe(true);
        }
    });

    it('keeps Vietnamese, Tesseract reads it better than the models', () => {
        expect(isDataUseful('vie')).toBe(true);
    });

    it('drops the traineddata of the languages the MNN models read', () => {
        for (const name of ['eng', 'fra', 'deu', 'jpn', 'chi_sim', 'rus', 'kor']) {
            expect(isDataUseful(name), name).toBe(false);
        }
    });

    it('drops what is not a language', () => {
        for (const name of ['osd', 'equ', 'pdf.ttf']) {
            expect(isDataUseful(name), name).toBe(false);
        }
    });
});

describe('languagesToSelect', () => {
    it('on iOS, the languages Vision does not read', () => {
        const ids = languagesToSelect(createTestEngines({ visionLanguages: ['en-US', 'fr-FR', 'ja-JP', 'vi-VT'] }));
        for (const id of ['he', 'el', 'ta', 'ko']) {
            expect(ids, id).toContain(id);
        }
        for (const id of ['en', 'fr', 'ja', 'vi']) {
            expect(ids, id).not.toContain(id);
        }
    });

    it('on Android, the languages the default model does not read well', () => {
        const ids = languagesToSelect(createTestEngines());
        for (const id of ['ja', 'ko', 'ru', 'he', 'vi', 'ar']) {
            expect(ids, id).toContain(id);
        }
        for (const id of ['en', 'fr', 'pl', 'zh-Hans']) {
            expect(ids, id).not.toContain(id);
        }
    });

    it('leaves out the languages no engine reads', () => {
        expect(languagesToSelect(createTestEngines())).not.toContain('zgh');
    });
});

describe('a registered engine', () => {
    // an engine nobody knows in the planner: it reads Greek better than the others, once its files are downloaded
    const greek: OcrEngine = {
        name: 'mnn',
        run: () => Promise.reject(new Error('not run')),
        affinity: (language) => (language === 'el' ? AFFINITY.best : undefined),
        potential: (language) => (language === 'el' ? AFFINITY.best : undefined),
        attempts: (languages) => [{ engine: 'mnn', languages, codes: [], model: 'greek' }],
        propose: () => ({ models: [{ id: 'greek', bytes: 10, languages: ['el'], reason: 'script' }] })
    };

    it('takes the languages it reads the best, in the round of the others', () => {
        const result = planOcr([...createTestEngines({ installedModels: [TINY] }), greek], ['fr', 'el']);
        expect(result.rounds).toEqual([
            [
                { engine: 'mnn', languages: ['fr'], codes: [], model: TINY },
                { engine: 'mnn', languages: ['el'], codes: [], model: 'greek' }
            ]
        ]);
    });

    it('proposes what it needs, and nothing else reads those languages', () => {
        const result = proposeOcr([...createTestEngines(), greek], ['el']);
        expect(result.models.map((model) => model.id)).toEqual(['greek']);
        expect(result.totalBytes).toBe(10);
    });
});
