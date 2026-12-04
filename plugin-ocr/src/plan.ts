import { allLanguages, normalizeLanguages } from './languages';
import type { OcrAttempt, OcrEngine, Proposals } from './types';

export interface OcrPlan {
    /**
     * The attempts of a round are complementary (one per script): run them all and merge their lines.
     * Go to the next round only when the lines of a round are empty (or all its attempts failed).
     */
    rounds: OcrAttempt[][];
    /** what to download for the languages no installed engine reads well */
    proposals: Proposals;
    /** the languages no engine reads */
    unsupported: string[];
}

/** the engine that reads each language the best, by the `rank` it gives, the first of the list among equals */
function groupByBestEngine(engines: readonly OcrEngine[], languages: string[], rank: (engine: OcrEngine, language: string) => number | undefined) {
    const groups = new Map<OcrEngine, string[]>();
    const left: string[] = [];
    for (const language of languages) {
        let best: { engine: OcrEngine; rank: number } | undefined;
        for (const engine of engines) {
            const engineRank = rank(engine, language);
            if (engineRank !== undefined && (!best || engineRank > best.rank)) {
                best = { engine, rank: engineRank };
            }
        }
        if (best) {
            groups.set(best.engine, [...(groups.get(best.engine) ?? []), language]);
        } else {
            left.push(language);
        }
    }
    return { groups, left };
}

/** one attempt per engine and per script for the languages each engine reads the best with what is installed */
function readNow(engines: readonly OcrEngine[], languages: string[]): OcrAttempt[] {
    const { groups } = groupByBestEngine(engines, languages, (engine, language) => engine.affinity(language));
    return engines.flatMap((engine) => {
        const assigned = groups.get(engine);
        return assigned ? engine.attempts(assigned) : [];
    });
}

/** what to download so that the languages are read: each engine says it for the languages it would read the best */
export function proposeOcr(engines: readonly OcrEngine[], languages: string[]): Proposals {
    const ids = normalizeLanguages(languages);
    const { groups, left } = groupByBestEngine(engines, ids, (engine, language) => engine.potential(language));
    const proposals: Proposals = { models: [], tessdata: [], unsupported: left, totalBytes: 0 };
    for (const engine of engines) {
        const { models = [], tessdata = [] } = engine.propose(groups.get(engine) ?? []);
        proposals.models.push(...models);
        proposals.tessdata.push(...tessdata);
    }
    proposals.totalBytes = proposals.models.reduce((sum, model) => sum + model.bytes, 0);
    return proposals;
}

/**
 * Which attempts to run, in which rounds, for languages. Each language goes to the engine that reads it the best with what is installed
 * (Vision when it reads it, a model, Tesseract). The attempts of the engines are the first round, in the order of the engines. Then
 * the engines that detect the language by themselves (Vision) get a round with it. Then the other engines read all the languages, then
 * the engines that can read all of them as last resort (Tesseract). When the language is not known, each engine has its round.
 */
export function planOcr(engines: readonly OcrEngine[], languages: string[]): OcrPlan {
    const ids = normalizeLanguages(languages);
    const rounds: OcrAttempt[][] = [];
    const addRound = (attempts: OcrAttempt[]) => {
        // `preferred` only has a meaning when the lines of other attempts compete
        const round = attempts.length === 1 ? attempts.map(({ preferred, ...attempt }) => attempt) : attempts;
        if (round.length && !rounds.some((existing) => JSON.stringify(existing) === JSON.stringify(round))) {
            rounds.push(round);
        }
    };
    if (ids.length) {
        addRound(readNow(engines, ids));
        for (const engine of engines) {
            const detect = engine.detect?.(ids);
            addRound(detect ? [detect] : []);
        }
        addRound(
            readNow(
                engines.filter((engine) => !engine.detect),
                ids
            )
        );
        for (const engine of engines) {
            const fallback = engine.fallback?.(ids);
            addRound(fallback ? [fallback] : []);
        }
    } else {
        engines.forEach((engine) => addRound(engine.attempts([])));
    }
    const proposals = proposeOcr(engines, ids);
    return { rounds, proposals, unsupported: proposals.unsupported };
}

/**
 * The languages the user has to choose to get them read: no engine reads them without it (Vision, or else the default model), and an
 * engine reads them once its model is downloaded. The others are read whatever is chosen.
 */
export function languagesToSelect(engines: readonly OcrEngine[]): string[] {
    return allLanguages().filter((id) => !engines.some((engine) => engine.readsByDefault?.(id)) && engines.some((engine) => engine.potential(id) !== undefined));
}

/** below this a page may well have no text */
const LARGE_IMAGE_MIN_SIDE = 600;
/** the small model reads all of these: when the language is not known, it is the one that covers the most */
const BROAD_LANGUAGES = ['en', 'zh-Hant', 'ja'];

/**
 * What to download after 0 lines were found on a large image: what the `languages` that may be on it (all the ones of the user, or the
 * ones to try) need, what reads the most when there are none. undefined when the image is small or there is nothing more to try.
 */
export function suggestAfterEmptyResult(engines: readonly OcrEngine[], languages: string[], imageWidth: number, imageHeight: number): Proposals | undefined {
    if (Math.min(imageWidth, imageHeight) < LARGE_IMAGE_MIN_SIDE) {
        return undefined;
    }
    const proposals = proposeOcr(engines, languages.length ? languages : BROAD_LANGUAGES);
    return proposals.models.length || proposals.tessdata.length ? proposals : undefined;
}
