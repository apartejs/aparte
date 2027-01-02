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
        // Whole names: a string alias is a prefix, and would send `@aparte/core/icons` to `index.ts/icons`.
        alias: [
            { find: /^@aparte\/core$/, replacement: resolve(__dirname, '../../core/src/index.ts') },
            { find: /^@aparte\/core\/icons$/, replacement: resolve(__dirname, '../../core/src/icons.ts') },
        ],
    },
});
