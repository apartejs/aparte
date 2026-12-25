import { defineConfig } from 'vitest/config';

/** The server half of the example: its tools, on a real folder and with real commands. */
export default defineConfig({
    test: {
        globals: true,
        environment: 'node',
        include: ['server/**/*.test.ts'],
    },
});
