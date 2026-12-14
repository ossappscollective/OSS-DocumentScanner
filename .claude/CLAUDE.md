# NativeScript — working agreement

Shared agent docs, skills and path-scoped rules live in the `tools` submodule — index in [`tools/agents/README.md`](../tools/agents/README.md). This file holds only what is specific to this repo.

@../tools/agents/principles.md

@../tools/agents/running-the-app.md

## Two apps, one repo

The same code builds **OSS DocumentScanner** (`com.akylas.documentscanner`, the default) and **OSS CardWallet** (`com.akylas.cardwallet`). `APP_ID` picks the app; the `CARD_APP` build global (`app.webpack.config.js`) is `true` for CardWallet. A change that touches shared code or `CARD_APP` branches must work in both: say which app(s) you verified.

Env files, all from the **same** app (`running-the-app.md` explains why). `.env.<app>` sources its own `.env.ci.<app>`:

| File | Content |
| --- | --- |
| `.env.ci` | committed, shared by both apps |
| `.env.ci.<app>` | committed: `APP_ID`, `APP_BUILD_PATH`, `APP_RESOURCES`, store ids, `TAG_PREFIX`, `IGNORE_APP_SCOPE` |
| `.env.<app>` | secrets, gitignored; sources `.env.ci.<app>` |

```bash
app=documentscanner   # or cardwallet
set -a; . ./.env.ci; . ./.env.$app; set +a
```

Then run as in `running-the-app.md`. Per-app paths: `App_Resources/<app>`, `build/<app>`, `fastlane/metadata/com.akylas.<app>`. Without `APP_ID`, DocumentScanner is built.

## Repo facts

Things the shared skills cannot derive; they point here.

- **Default branch**: `main`. On a fork, rebase onto `upstream/main`.
- **Commits**: Conventional Commits, enforced by the `@commitlint/config-conventional` config inline in `package.json`. No local hook: commitlint runs in CI. Release notes are built from the commits and filter on **exact** scopes: `ios` / `android` for a platform-specific change, `documentscanner` / `cardwallet` for a change visible in one app only (`fastlane` drops the other app's scope through `IGNORE_APP_SCOPE`), combined as `fix(ios,cardwallet): …`. An unscoped commit appears in both apps' notes. Other scopes follow the feature (`card`, `ocr`, `list`…): derive the vocabulary from `git log`, as the `commit` skill says.
- **Pull requests**: draft, English. The repo has no PR template, so `open-pr` writes a clean default body.
- **Tests**: **Vitest** — `yarn test` or `yarn test:watch`. Isolate with `npx vitest run <path>` or `-t '<name>'`; `yarn vitest` fails on Yarn 4, so use `npx` for the binary. Config is [`vitest.config.ts`](../vitest.config.ts) (`~`/`@shared` aliases, node environment); tests are `app/**/*.test.ts`. A new webpack `DefinePlugin` global (`defines` in `app.webpack.config.js`) must be mirrored in its `define` block, or any module using it fails on import. The `unit-tests` workflow only runs on manual dispatch.
- **Types / lint**: `yarn svelte-check`; `npx eslint <files>` (flat config [`eslint.config.mjs`](../eslint.config.mjs), which ignores `plugin-nativeprocessor`, `opencv`, `tesseract` and `zxingcpp`); Prettier is enforced ([`.prettierrc.js`](../.prettierrc.js)).
- **Running**: needs the git submodules (`tools`, `zxingcpp`) and the native libs that are not in git (opencv, tesseract): see `Readme.md` "Building Setup" and [`scripts/native-libs/README.md`](../scripts/native-libs/README.md).

## Code style (this repo)

On top of the shared rules:

- Layouts are declarative: sizes are constants, `%`, `auto` or star rows/columns. Never compute a size in JS from a measured view (e.g. the height of another block), from image dimensions or ratios — that needs a second render pass and makes the screen jump. One layout per case (with/without code, with/without photos...), the content fits its slot: an image sizes itself (`aspectFit`, centered, `aspectRatio` from the data) and keeps its own rounded corners. The only measure allowed is the height of the page itself.
- Simplify layouts: one `label` with `span`s (and a `\n`) instead of a stack of labels; no `{#if __IOS__}` / `{#if __ANDROID__}` around markup in templates. Share the markup and style the platform difference with CSS (`app.ios.scss` / `app.android.scss`), `ios:` / `android:` prefixed attributes, or a variant name both platforms map (`ui-button`: `contained`, `flat`, `text`, `outline`). A platform ternary is fine in a script.
- Icons: `sys://` symbols on iOS and `res://` vector drawables on Android, so that no bitmap is created per icon. Without a native one, use an icon font glyph. Avoid `ImageSource` icons.

## Repo layout

A **svelte-native** app (`@nativescript-community/svelte-native`, `@akylas/nativescript`). Package manager is **yarn 4 (Berry)** — npm breaks the `portal:` local deps, so always use `yarn`. Yarn workspaces: `./`, `./plugin-nativeprocessor`; no nx / lerna. Entry: `app/bootstrap.ts` → `app/app.ts`.

All app code lives under `app/`:

- `app/components/` — all `.svelte` screens/components/modals, grouped by feature (`camera`, `edit`, `list`, `ocr`, `pdf`, `pkpass`, `qrcode`, `security`, `settings`, `view`, `common`, `widgets`). Platform-specific logic uses `.android.ts` / `.ios.ts`.
- `app/services/` — domain singletons (`documents.ts`, `sync.ts`, `ocr.ts`, `security.ts`, `api.ts`, `backup.ts`), backed by SQLite (`@akylas/kiss-orm`, `app/db/`) + `@nativescript-community/preferences`. `app/webdav/` is the WebDAV client used by sync.
- `app/models/`, `app/utils/`, `app/helpers/`, `app/transformers/`, `app/workers/`, `app/i18n/`, `app/themes/`, `app/assets/`.
- State: light **svelte stores** (`app/utils/svelte/store.ts`) plus the service singletons above.

Native code, in the repo root:

- `plugin-nativeprocessor/` — the camera, document detection, OCR, QR code and PDF native plugin (Android Java/Kotlin + C++, iOS Swift + Objective-C++). Details and build rules load by themselves when you touch it: [`.claude/rules/nativeprocessor.md`](rules/nativeprocessor.md).
- `plugin-shared/`, `plugin-zip/` — small native-only plugins (`platforms/`, `typings/`).
- `cpp/` — C++ shared by both platforms; `zxingcpp/` (submodule), `opencv/` and `tesseract/` (libs, not in git).

Others: `App_Resources/<app>/`, `fastlane/` (store metadata per app), `docs-site/` (Docusaurus documentation website), `docs/` (design notes), `e2e/`, `graphics/`, and the `tools` submodule (shared app tooling and agent docs). Sentry is available but gated behind `NS_SENTRY=1` / `.sentry` build variants.

## Library documentation

Use the Context7 MCP when you need library/API/framework documentation, setup, or configuration steps — don't wait to be asked. Exception: for NativeScript itself, prefer this repo's source and the `Readme.md`.
