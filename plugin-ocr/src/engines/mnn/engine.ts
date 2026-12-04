import { languageScript } from '../../languages';
import { AFFINITY } from '../../types';
import type { EngineProposals, OcrAttempt, OcrEngine, OcrImage, OcrLine, OcrResult } from '../../types';
import { ALL_RECOGNIZERS, DEFAULT_MODEL, RECOGNIZERS, chooseModels, coverage, downloadBytes, isMostAccurate, qualityCost, recognizer, withRequirements } from './models';
import type { ModelPick, ModelProposal, Quality } from './models';
import type { ModelPaths, ModelStore } from './store';

export interface MnnRuntimeResult {
    lines: OcrLine[];
    imageWidth: number;
    imageHeight: number;
    rotation: number;
}

/** what the engine needs of MNNOcr (plugin-mnn) */
export interface MnnRuntime {
    recognize(image: OcrImage): Promise<MnnRuntimeResult>;
    destroy(): void;
}

export interface MnnFiles {
    detModelPath: string;
    recModelPath: string;
    dictPath: string;
}

/** what the engine needs of the ModelStore */
export type ModelSource = Pick<ModelStore, 'list'> & { paths(model: string): ModelPaths | undefined };

export interface MnnEngineOptions<Store extends ModelSource> {
    store: Store;
    create(files: MnnFiles): MnnRuntime;
    /** default: fast */
    quality?(): Quality;
    now?(): number;
}

/**
 * PP-OCR on MNN: one recognizer per script, downloaded on demand into the store. A loaded recognizer is kept for the next images:
 * `free` it when the memory is needed.
 */
export class MnnEngine<Store extends ModelSource = ModelStore> implements OcrEngine {
    readonly name = 'mnn';
    private readonly runtimes = new Map<string, MnnRuntime>();

    constructor(private readonly options: MnnEngineOptions<Store>) {}

    get store() {
        return this.options.store;
    }

    private get quality() {
        return this.options.quality?.() ?? 'fast';
    }

    private load(model: string) {
        const loaded = this.runtimes.get(model);
        if (loaded) {
            return loaded;
        }
        const paths = this.store.paths(model);
        if (!paths) {
            throw new Error(`the model ${model} is not installed`);
        }
        const runtime = this.options.create({ detModelPath: paths.det, recModelPath: paths.rec, dictPath: paths.dict });
        this.runtimes.set(model, runtime);
        return runtime;
    }

    async run(image: OcrImage, attempt: OcrAttempt): Promise<OcrResult> {
        const { model } = attempt;
        if (!model) {
            throw new Error('the MNN attempt has no model');
        }
        const now = this.options.now ?? Date.now;
        const runtime = this.load(model);
        const start = now();
        const { imageHeight, imageWidth, lines, rotation } = await runtime.recognize(image);
        return { engine: 'mnn', model, lines, imageWidth, imageHeight, durationMs: now() - start, rotation };
    }

    /** destroys the loaded models of a recognizer, or all of them */
    free(model?: string): void {
        for (const [id, runtime] of [...this.runtimes]) {
            if (model === undefined || model === id) {
                runtime.destroy();
                this.runtimes.delete(id);
            }
        }
    }

    private bestCoverage(language: string, models: readonly string[]) {
        const script = languageScript(language);
        const levels = models.map((id) => recognizer(id)).map((model) => (model ? coverage(model, script) : undefined));
        if (levels.includes('good')) {
            return AFFINITY.good;
        }
        return levels.includes('fair') ? AFFINITY.fair : undefined;
    }

    affinity(language: string) {
        return this.bestCoverage(language, this.store.list());
    }

    potential(language: string) {
        return this.bestCoverage(language, ALL_RECOGNIZERS);
    }

    readsByDefault(language: string) {
        return coverage(RECOGNIZERS[0], languageScript(language)) === 'good';
    }

    attempts(languages: string[]): OcrAttempt[] {
        const installed = this.store.list();
        if (!languages.length) {
            // the language is not known: the models that read Latin read the most
            const candidates = RECOGNIZERS.filter((candidate) => candidate.good.includes('latin') && installed.includes(candidate.id));
            const model = this.quality === 'accurate' ? candidates.at(-1) : candidates[0];
            return model ? [{ engine: 'mnn', languages: [], codes: [], model: model.id }] : [];
        }
        // a model reads some languages well and others with a loss: still one run
        const models: ModelPick[] = [];
        for (const pick of chooseModels(languages, installed, qualityCost(this.quality)).picks) {
            const same = models.find((other) => other.model === pick.model);
            if (same) {
                same.languages.push(...pick.languages);
            } else {
                models.push({ ...pick, languages: [...pick.languages] });
            }
        }
        models.sort((first, second) => languages.indexOf(first.languages[0]) - languages.indexOf(second.languages[0]));
        return models.map(({ languages: covered, model }): OcrAttempt => ({ engine: 'mnn', languages: covered, codes: [], model }));
    }

    propose(languages: string[]): EngineProposals {
        const { quality } = this;
        const installed = this.store.list().flatMap((id) => recognizer(id) ?? []);
        const needed = languages.filter((id) => !installed.some((model) => coverage(model, languageScript(id)) === 'good' && (quality === 'fast' || isMostAccurate(model.id, languageScript(id)))));
        const present = withRequirements(this.store.list());
        const models: ModelProposal[] = [];
        for (const { languages: covered, model } of chooseModels(needed, ALL_RECOGNIZERS, qualityCost(quality, (id) => downloadBytes(id, present))).picks) {
            const improves = installed.some((candidate) => covered.some((language) => coverage(candidate, languageScript(language)) === 'fair'));
            // the fast model would have read them as well
            const fastEnough = covered.every((language) => coverage(RECOGNIZERS[0], languageScript(language)) === 'good');
            const reason = improves || (quality === 'accurate' && fastEnough) ? 'accuracy' : model === DEFAULT_MODEL ? 'default' : 'script';
            models.push({ id: model, bytes: downloadBytes(model, present), languages: covered, reason });
            for (const id of withRequirements([model])) {
                present.add(id);
            }
        }
        return { models };
    }
}
