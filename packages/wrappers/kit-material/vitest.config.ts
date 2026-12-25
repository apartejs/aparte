import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

// The components are drawn in a browser by `e2e/tests/kit-*.spec.ts`: here, what no browser is needed for.
export default defineConfig({
    test: {
        globals: true,
        environment: 'node',
        root: fileURLToPath(new URL('.', import.meta.url)),
        include: ['src/**/*.spec.ts'],
    },
});
