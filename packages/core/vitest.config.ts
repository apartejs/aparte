import { defineConfig } from 'vitest/config';

export default defineConfig({
    test: {
        include: ['src/**/*.{test,spec}.ts'],
        globals: true,
        environment: 'jsdom',
        setupFiles: ['./vitest.setup.ts', './vitest.elements.ts'],
        // Some tests load core again for each case, to have two copies of it or a page nothing
        // has touched. On a busy machine that takes more than the default 5 s. No test here
        // measures a duration through its timeout: it only catches one that hangs.
        testTimeout: 20_000,
        hookTimeout: 20_000,
        // Core runs the engine's loop (D1). Inline the package so Vite resolves it
        // and honours the source condition below — the tests then exercise the
        // engine's SOURCE, not a dist that may be a build behind.
        server: { deps: { inline: ['@aparte/engine'] } },
    },
    resolve: {
        conditions: ['@aparte-workspace/source', 'module', 'browser', 'development'],
    },
});
