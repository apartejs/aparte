import { defineConfig } from 'vitest/config';
import { resolve, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));

export default defineConfig({
    test: {
        globals: true,
        // Node, not jsdom: the adapter needs no DOM, and fake-indexeddb clones with Node's
        // `structuredClone`, which cannot clone jsdom's Blob.
        environment: 'node',
        include: ['src/**/*.test.ts'],
        // Core's Node entry: the conversation manager without the elements, which need a DOM.
        alias: {
            // Before the bare name: a string alias also matches as a prefix.
            '@aparte/core/elements': resolve(__dirname, '../../core/src/elements.ts'),
            '@aparte/core/headless': resolve(__dirname, '../../core/src/index.node.ts'),
            '@aparte/core/kit': resolve(__dirname, '../../core/src/kit.ts'),
            '@aparte/core/logic': resolve(__dirname, '../../core/src/logic.ts'),
            '@aparte/core': resolve(__dirname, '../../core/src/index.node.ts'),
        },
    },
});
