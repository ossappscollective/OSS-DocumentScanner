import { defineConfig } from 'vitest/config';

// Standalone: the tests of this plugin import no NativeScript module, so they need neither the
// setup file nor the aliases of the app config. Run with `npx vitest run --config plugin-ocr/vitest.config.mts`.
export default defineConfig({
    test: {
        globals: true,
        environment: 'node',
        include: ['plugin-ocr/**/*.test.ts']
    }
});
