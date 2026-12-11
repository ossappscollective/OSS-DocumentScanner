# plugin-ocr

One OCR API for the app, over three engines, with the download of the models:

- **Apple Vision** (`VNRecognizeTextRequest`, accurate) on iOS: the fastest, as good or better than the others for the languages it supports.
- **MNN PP-OCR** (`plugin-mnn`) for what Vision does not read, and on Android. The recognizers are downloaded on demand.
- **Tesseract** (`plugin-tesseract`) as a small fallback, for the languages that have no MNN model (Hebrew, Punjabi...) and for Vietnamese and Arabic on Android.

`app/services/ocr.ts` is the app side: it builds the engines of the platform with `createDefaultOcr`, turns a `Recognition` into `OCRData` (with the `quad` of each line) and downloads the proposed models.

```
index.ts                          public API
references.d.ts                   NativeScript and own typings (com.akylas..., VisionOcr) for the IDE
src/languages.ts                  language tags -> canonical ids, script and Tesseract name of a language
src/types.ts                      OcrEngine (what an engine does and tells the planner), OcrAttempt, OcrResult, Proposals
src/plan.ts                       planOcr: which engines to run, in which rounds. proposeOcr, suggestAfterEmptyResult: what to download. languagesToSelect
src/recognize.ts                  Ocr: runs a plan with the fallbacks
src/defaults.ts                   createDefaultOcr: the engines of the platform, wired with NativeScript
src/engines/index.<platform>.ts   the engines registered on the platform: add the factory of a new engine here
src/engines/mnn/                  MnnEngine, the catalog of the recognizers (models.ts), the model store: download, size check, atomic install (store.ts), the NativeScript wiring (create.ts)
src/engines/tesseract/            TesseractEngine, create.ts
src/engines/vision/               VisionEngine (iOS only: only registered by index.ios.ts), bridge.ts calls VisionOcr
platforms/ios/src                 ObjC: VisionOcr (Vision), compiled into the app target
```

## Adding an engine

Write a folder in `src/engines/<name>/` with a class implementing `OcrEngine` (see `src/types.ts`) and a factory taking `DefaultOcrOptions`, then add the factory to `src/engines/index.<platform>.ts` of the platforms that have it. The planner knows nothing of the engines by name: for each language an engine says how well it reads it now (`affinity`) and once its files are downloaded (`potential`), the language goes to the highest, and the engine builds its attempts (`attempts`) and its download proposals (`propose`). `detect` (the language is found by the engine: Vision) and `fallback` (reads all the languages as last resort: Tesseract) are optional. What an engine downloads and how is its own business: the MNN models and their store are in `engines/mnn`.

## API

```ts
import { createDefaultOcr } from 'plugin-ocr';

const { ocr, store } = createDefaultOcr({ tesseractDataPath: () => ocrService.currentDataPath });

const recognition = await ocr.recognize(imagePath, { languages: ['fr-FR', 'ja'] }); // [] when the language is not known
recognition.lines;      // [{ text, confidence, quad, box }] in pixels of the image, reading order
recognition.engine;     // 'vision' | 'mnn' | 'tesseract'
recognition.model;      // recognizer id (MNN), traineddata names (Tesseract), Vision tags
recognition.reports;    // one entry per attempt run: engine, lines found, duration, error
recognition.suggestion; // set when nothing was found on a large image: what to download (see below)

const { proposals } = ocr.plan(deviceAndDocumentLanguages);
// { models: [{ id, bytes, languages, reason }], tessdata: [{ name, languages, reason }], unsupported, totalBytes }
await store.download(proposals.models[0].id, { onProgress: (received, total) => {} }); // store.cancel(id) to stop it
```

| | |
| --- | --- |
| `normalizeLanguage(tag)` | `fr`, `fr-FR`, `pt_BR`, `zh_TW`, `fra`, `chi_sim`, `vie`... to a canonical id: ISO 639-1 (or 639-3), plus the script where it matters: `zh-Hans`, `zh-Hant`, `sr-Latn`, `az-Cyrl`, `uz-Cyrl`. `zh` and `zh-CN` are `zh-Hans`, `zh-TW`/`zh-HK` `zh-Hant`. `no`/`nob`/`nor` are `nb`. |
| `ocr.plan(languages)` (`planOcr(engines, languages)`) | `{ rounds, proposals, unsupported }`, see below |
| `proposeOcr(engines, languages)` | what to download, deduplicated, with the total size. Never proposes what Vision reads (iOS) nor what an installed model reads well |
| `suggestAfterEmptyResult(engines, languages, imageWidth, imageHeight)` | `proposeOcr` for the languages that may be on a large page (shortest side 600 px or more) where no line was found. `undefined` for a small image or when there is nothing more to try. With no language it proposes the small model (reads Latin, Chinese and Japanese) |
| `new ModelStore(...)` | `isInstalled`, `paths`, `list`, `getState`, `onStateChange`, `download(id, { onProgress })`, `cancel(id)`, `remove` |
| `Ocr`, `MnnEngine.free(model?)` | the facade (`ocr.engines`), and the way to free the loaded MNN models (they stay loaded between images) |

### Mixed languages

Languages read by one model are one attempt (`['en', 'vi']` with only the tiny model is one run, not two). Vietnamese is read better by Tesseract `vie` than by the MNN models (they miss stacked diacritics): when its traineddata is installed and other attempts run in the same round, its attempt is `preferred`, and its lines win on the same spot (IoU above 0.5) whatever their confidence. The lines the others found elsewhere are kept.

### Quality

`quality: 'fast' | 'accurate'` (`createDefaultOcr({ quality: () => ... })`, an option of the MNN engine). Fast (default) reads a language with the smallest model that reads it well. Accurate reads it with the biggest one: Latin and Chinese go to v6 small instead of v6 tiny (31 MB instead of 6 MB, slower), and it is proposed (reason `accuracy`) even when tiny is installed. Until the small model is downloaded the installed one is used. Scripts that have a single model (Korean, Cyrillic...) are not affected, nor is Vision.

`tesseractOnly: () => boolean` (`createDefaultOcr({ tesseractOnly: () => ... })`, an option of `Ocr`, asked at each use): the user wants Tesseract alone. Only the Tesseract engine plans and runs, so the languages are read from their traineddata, which is what `proposals` asks to download, and a language without traineddata is `unsupported`. The traineddata of a language is then never obsolete.

### Plan: rounds

`planOcr` returns `rounds: OcrAttempt[][]`.

- The attempts of **one round are complementary**: one per script (`['en', 'ja']` is one attempt on the small model, `['ja', 'ru']` two: small and cyrillic). They all run and their lines are merged: of two lines on the same spot (IoU above 0.5) the most confident stays, the result is sorted top to bottom, then left to right.
- The next round runs only when the lines of the round are empty, or all its attempts failed. Rounds are, in this order: Vision (iOS), Vision detecting the language itself (iOS, when the languages chosen found nothing), the installed MNN models with Tesseract for the languages that have no model, Tesseract for everything when all the traineddata are installed. Identical rounds are dropped.
- On iOS, when Vision reads all the languages the first round is Vision alone. When it reads only some of them (`['fr', 'he']`), the first round is Vision for those and the other engines for the rest, and the second round has no Vision at all. This differs from "Vision when it reads all of them, else the models": it saves a model download for languages Vision reads.
- When Vision found nothing with the languages the user chose (they may be wrong), the next round is Vision detecting the language, before the other engines. Not added when Vision reads none of the languages (Hebrew): it would not read them either. `Ocr.languagesToSelect()` lists the languages the user has to choose: the ones no engine reads by default (Vision on iOS, the default model).
- No language (`[]`) on iOS: Vision detects the language (`automaticallyDetectsLanguage`), then the default model (v6 tiny, else small).
- Only what is runnable is in the rounds (installed model, installed traineddata). `proposals` says what to download for the rest. No round at all: `recognize` throws `OcrUnavailableError` (with the plan). All the attempts failed: `OcrFailedError`. A round that ran and found nothing is not an error: the result is empty, with `suggestion` on a large image.
- Vision's list varies with the iOS version: `VisionEngine` asks the device (`VisionOcr.supportedLanguages()`). There is no Vision on Android: its engine is not registered there, and its files are never loaded.

## Language to engine

Numbers come from the benchmark on real phones (plugin-mnn). "tiny" is v6 tiny (det 1.7 MB + rec 4.5 MB + dictionary), "small" v6 small (det 9.8 MB + rec 21 MB). The v5 recognizers are 7.5 to 13 MB each and share the v5 detector (4.7 MB). Sizes are the real ones in `src/engines/mnn/models.ts`.

| Language | iOS | Android (and iOS when Vision does not read it) | Measured, caveats |
| --- | --- | --- | --- |
| en fr de es it pt nl sv nb da fi pl cs ro tr id ms | Vision | tiny | tiny reads Latin languages well. Not in Vision on iOS 18.6: tr id cs da nl nb nn ms pl ro sv fi (see below) |
| hr hu ca eu gl et eo oc | tiny | tiny | not in Vision. `kab` is read at about 90% recall |
| other Latin languages (sk sl lt lv is mt sq af...) | tiny | tiny | Latin script, **not benchmarked** |
| zh-Hans | Vision | tiny | tiny: 4.6% line CER |
| zh-Hant | Vision | small, else tiny | tiny covers about 90% of the characters: small is proposed (reason `accuracy`) when only tiny is installed |
| ja | Vision | small | tiny cannot (44% CER), small 6% CER and also reads vertical Japanese. Vision cannot read vertical Japanese |
| ko | Vision | v5 korean | |
| ru uk | Vision | v5 cyrillic | v5 eslav also reads ru/uk/be, cyrillic was the one benchmarked |
| bg be sr mk | v5 cyrillic | v5 cyrillic | kk ky mn tg tt use it too: dictionary has the letters, not benchmarked |
| ar | Vision | Tesseract `ara` when its data is installed, else v5 arabic | v5 arabic finds about a third of the characters of dense book scans (page CER 70%) and Tesseract is as good on photos (60% against 62%): the model stays as the loss when `ara` is not installed. Right-to-left is handled in the core |
| fa ur | v5 arabic | v5 arabic | ur: the dictionary has the Urdu letters, **not benchmarked** |
| hi mr | Vision | v5 devanagari | ne, sa use it too |
| th | Vision | v5 th | |
| ta te | v5 ta / v5 te | v5 ta / v5 te | not in Vision |
| el | v5 el | v5 el | the v6 dictionary has no usable Greek, not in Vision |
| vi | Vision (99.5% recall) | Tesseract `vie` (100%) when its data is installed, else tiny (76% recall) or small (83%) | the v6 dictionary misses many stacked-diacritic letters. If Vision finds nothing, Tesseract `vie` is the next round |
| he | Tesseract `heb` | Tesseract `heb` | no MNN model, not in Vision |
| pa, bn | Tesseract `pan`, `ben` | same | pan reads 65% of the letters, ben 100% |
| zgh (Tifinagh) and the languages without a model nor a traineddata | unsupported | unsupported | reported in `unsupported` |

Vision caveats (measured with `platforms/ios/src` in a throwaway Xcode harness, see "Verified"):

- The list of languages changes with the iOS version: 33 on iOS 27.0, only 18 on iOS 18.6 (no tr id cs da nl no nn nb ms pl ro sv fi hi mr). That is why the plan takes the list of the device.
- Vision confidence only takes the values 0.3, 0.5 and 1: it cannot trigger a fallback. The plan decides by language support, then by "0 lines".
- A language Vision does not support is expected to give 0 lines silently. In the harness `he-IL` was **ignored** (25 lines read as with the automatic detection) on iOS 18.6 and 27.0, so 0 lines is not guaranteed: do not rely on Vision to refuse a language, rely on the list.

Everything is derived from `plugin-mnn/models/manifest.json` (ids, paths, base URL `https://www.modelscope.cn/models/RapidAI/RapidOCR/resolve/v3.10.0/`). The sizes of the `.mnn` files are in `src/engines/mnn/models.ts` (the manifest only has the ones of the dictionaries): the catalog test fails when an id or a path leaves the manifest. v6 medium and the v5 `en`, `latin`, `eslav` and `ch` recognizers are in the manifest but not in the catalog (no measured use).

## Model store

`<documents>/ocr-models/<id>/<files>` (`id` is the recognizer id, its detector has its own folder). A file is downloaded to `ocr-models/.downloads`, its size is checked, then it is moved in place: what is in a model folder is complete. The dictionary lands before the model, so a model is installed when all its files and the ones of its detector are there. Removing a recognizer removes its detector when no other installed recognizer needs it.

- The downloader (`@nativescript-community/https`, as `OCRService` does for the traineddata, peer dependency), the hasher and the file system are injected: the logic is tested with fakes.
- The files come from the base URL over HTTPS and are not hashed. The size of each file is checked against the catalog, a short file rejects with `IncompleteDownloadError`.
- `download` on a model already downloading returns the same promise. `store.cancel(id)` cancels the request by its tag (`cancelRequest`), removes the partial files and rejects with `DownloadAbortedError` (`name: 'AbortError'`). No resume.
- `download(id)` also downloads the detector, and only what is missing. The progress counts the bytes of all the files of that call.

## Tests

```sh
npx vitest run --config plugin-ocr/vitest.config.mts
```

The root `vitest.config.ts` also includes `plugin-ocr/**/*.test.ts`, but it does not start in this checkout (its setup file mocks `@akylas/nativescript-app-utils`, whose `main` is `index` while the package only ships `index.android.js` / `index.ios.js`: vite cannot resolve the entry). The config of this folder needs neither the setup file nor the aliases: no test imports NativeScript. The `create.ts` files of the engines, `engines/vision/bridge.ts` and the `engines/index.<platform>.ts` are the only files with NativeScript imports and are not unit tested.

## Verified

- Unit tests (languages, plan, proposals, store, facade, engines, an engine registered from outside).
- `platforms/ios/src` was built and run with `xcodebuild test` in a throwaway Swift package (outside the repo, own simulators iOS 27.0 and 18.6, deleted afterwards) on a 1394 x 1836 page, auto-detection, forced `fr-FR` + `en-US`, a page lying on its side, the same page with an EXIF orientation, a `UIImage`, a missing file, `supportedLanguages`:
  - iOS 18.6: the 25 lines of the earlier plugin-mnn/demo-ios results are identical (text), as are the 25 lines of the rotated page. iOS 27.0: 24 of 25 (`LIS` read as `SIT`) and `•` read as `・` on two lines of the rotated page: the Vision revision changes the text a little.
  - The EXIF orientation is applied: the sideways page stored with orientation 8 gives the dimensions and the boxes of the upright page (`Aurora Air` at x 206, y 242).
  - The completions arrive on the main queue.
- `yarn svelte-check`: 2 errors, 2 warnings, as before; none in `plugin-ocr`.

## Not done

- App: `MnnEngine.free()` on memory pressure, the page rotation is not given to Tesseract any more, the Tesseract traineddata download stays in `OCRService`.
- `src/defaults.ts` was run on an Android phone (download, cancel, install, OCR), not on iOS.
- No resume of a download, no update of the models (the version is the manifest one), no migration of `ocr-models`.
- `OcrResult.rotation` is the page rotation MNN applied; Vision and Tesseract report 0 (Vision turns the page itself, Tesseract rotates inside its own pipeline).
- Vision and MNN coordinates are in the frame they read: MNN reads the stored pixels (no EXIF), Vision applies the EXIF orientation. Give a path of an already upright image to get the same frame from both.
- One round runs its attempts one after the other (CPU and memory).
- The v5 recognizers also contain the 52 Latin letters, so a Russian page with English words might be read in one pass: not benchmarked, the plan runs tiny and cyrillic.
