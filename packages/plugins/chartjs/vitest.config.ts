import { defineConfig } from 'vitest/config';
import { resolve, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));

export default defineConfig({
    test: {
        globals: true,
        environment: 'jsdom',
        setupFiles: [resolve(__dirname, '../../core/vitest.setup.ts')],
        include: ['src/**/*.test.ts'],
        alias: {
            // Before the bare name: a string alias also matches as a prefix.
            '@aparte/core/drawing': resolve(__dirname, '../../core/src/drawing.ts'),
            '@aparte/core/elements': resolve(__dirname, '../../core/src/elements.ts'),
            '@aparte/core/headless': resolve(__dirname, '../../core/src/index.node.ts'),
            '@aparte/core/kit': resolve(__dirname, '../../core/src/kit.ts'),
            '@aparte/core/logic': resolve(__dirname, '../../core/src/logic.ts'),
            '@aparte/core': resolve(__dirname, '../../core/src/index.ts'),
        },
    },
});
