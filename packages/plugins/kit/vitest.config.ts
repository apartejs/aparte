import { defineConfig } from 'vitest/config';
import { resolve, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));

export default defineConfig({
    test: {
        globals: true,
        // The sheets are read as files; the elements and the kit are drawn.
        environment: 'jsdom',
        setupFiles: ['./vitest.setup.ts'],
        environmentMatchGlobs: [['src/__tests__/!(setup)*.test.ts', 'node']],
        include: ['src/**/*.test.ts'],
        alias: {
            '@aparte/core/headless': resolve(__dirname, '../../core/src/index.node.ts'),
            '@aparte/core/elements': resolve(__dirname, '../../core/src/elements.ts'),
            '@aparte/core/kit': resolve(__dirname, '../../core/src/kit.ts'),
            '@aparte/core/logic': resolve(__dirname, '../../core/src/logic.ts'),
            '@aparte/core': resolve(__dirname, '../../core/src/index.ts'),
        },
    },
});
