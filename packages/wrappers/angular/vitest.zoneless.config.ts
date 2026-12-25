import { defineConfig } from 'vitest/config';
import { resolve, dirname } from 'path';
import { fileURLToPath } from 'url';
import { angularJitSignals } from './vitest.jit-signals';

const __dirname = dirname(fileURLToPath(import.meta.url));

/**
 * What happens in a page that never loads zone.js, as a new Angular app is. A project of its own:
 * the main one loads zone.js before any spec (`vitest.setup.ts`), and it cannot be taken back.
 */
export default defineConfig({
    plugins: [angularJitSignals(__dirname)],
    test: {
        name: '@aparte/angular (zoneless)',
        globals: true,
        environment: 'jsdom',
        setupFiles: [resolve(__dirname, '../../core/vitest.setup.ts')],
        include: ['src/**/*.zoneless.test.ts'],
        alias: {
            // Before the bare name: a string alias also matches as a prefix.
            '@aparte/core/all': resolve(__dirname, '../../core/src/all.ts'),
            '@aparte/core/elements': resolve(__dirname, '../../core/src/elements.ts'),
            '@aparte/core/headless': resolve(__dirname, '../../core/src/index.node.ts'),
            '@aparte/core/kit': resolve(__dirname, '../../core/src/kit.ts'),
            '@aparte/core/logic': resolve(__dirname, '../../core/src/logic.ts'),
            '@aparte/core': resolve(__dirname, '../../core/src/index.ts'),
        },
    },
});
