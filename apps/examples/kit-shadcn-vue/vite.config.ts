import { fileURLToPath } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import vue from '@vitejs/plugin-vue';
import { defineConfig } from 'vite';

const page = (path: string): string => fileURLToPath(new URL(path, import.meta.url));

// Dev resolves @aparte/* from source, as the other examples do (see kit-vanilla's config).
export default defineConfig(({ mode }) => ({
    base: './',
    // The wrapper's sources write aparté's elements as tags.
    plugins: [vue({ template: { compilerOptions: { isCustomElement: (tag) => tag.startsWith('aparte-') } } }), tailwindcss()],
    // The sheet of `?kit=aparte` is awaited at the top of the entry; every browser 2.0 runs in knows how.
    build: { target: 'es2022', rollupOptions: { input: { chat: page('./index.html'), conformance: page('./conformance/index.html') } } },
    resolve: {
        // The pages import the harness and the real chat from `e2e/kit/`: their bare imports
        // resolve from here, and Vue is one for the app and for the wrapper.
        dedupe: ['vue', '@aparte/core', '@aparte/plugin-model-selector', '@aparte/plugin-streaming-markdown', '@aparte/provider-scenario'],
        alias: [
            { find: /^@\//, replacement: `${page('./src')}/` },
            ...(mode === 'development' ? [
                { find: '@aparte/kit/styles.css', replacement: page('../../../packages/plugins/kit/src/styles/bundle.css') },
                // The sheet it ends with.
                { find: '@aparte/core/styles.css', replacement: page('../../../packages/core/src/styles/bundle.css') },
            ] : []),
        ],
        ...(mode === 'development' ? { conditions: ['@aparte-workspace/source', 'module', 'browser', 'development|production'] } : {}),
    },
}));
