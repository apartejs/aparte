import { defineConfig } from 'vitest/config';
import { resolve, dirname } from 'path';
import { fileURLToPath } from 'url';
import vue from '@vitejs/plugin-vue';

const __dirname = dirname(fileURLToPath(import.meta.url));

export default defineConfig({
    plugins: [
        vue({
            template: {
                compilerOptions: {
                    isCustomElement: (tag) => tag.startsWith('aparte-'),
                },
            },
        }),
    ],
    test: {
        globals: true,
        environment: 'jsdom',
        // The wrapper mounts REAL core web components, so resolve `@aparte/core`
        // from source (its custom elements register on import) and reuse core's
        // jsdom polyfills (ResizeObserver, …).
        setupFiles: [resolve(__dirname, '../../core/vitest.setup.ts')],
        include: ['src/**/*.test.ts'],
        exclude: ['src/**/*.server.test.ts'],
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
