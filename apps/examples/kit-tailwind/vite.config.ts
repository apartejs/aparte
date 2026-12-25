import { fileURLToPath } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'vite';

const page = (path: string): string => fileURLToPath(new URL(path, import.meta.url));

// Dev resolves @aparte/* from source, as the other examples do (see kit-vanilla's config).
export default defineConfig(({ mode }) => ({
    base: './',
    plugins: [tailwindcss()],
    build: { rollupOptions: { input: { chat: page('./index.html'), conformance: page('./conformance/index.html') } } },
    resolve: {
        // The pages import the harness and the real chat from `e2e/kit/`: their bare imports
        // resolve from here.
        dedupe: [
            '@aparte/core',
            '@aparte/plugin-model-selector',
            '@aparte/plugin-streaming-markdown',
            '@aparte/provider-scenario',
        ],
        ...(mode === 'development'
            ? {
                  conditions: ['@aparte-workspace/source', 'module', 'browser', 'development|production'],
                  alias: [
                      {
                          find: '@aparte/core/styles.css',
                          replacement: page('../../../packages/core/src/styles/bundle.css'),
                      },
                  ],
              }
            : {}),
    },
}));
