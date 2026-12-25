import { fileURLToPath } from 'node:url';
import adapter from '@sveltejs/adapter-static';
import { sveltekit } from '@sveltejs/kit/vite';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'vite';

const page = (path: string): string => fileURLToPath(new URL(path, import.meta.url));

// Dev resolves @aparte/* from source, as the other examples do (see kit-vanilla's config).
export default defineConfig(({ mode }) => ({
    plugins: [
        tailwindcss(),
        sveltekit({
            compilerOptions: { runes: ({ filename }) => (filename.split(/[/\\]/).includes('node_modules') ? undefined : true) },
            // Pages for the browser alone, in the folder the other examples build in.
            adapter: adapter({ pages: 'dist', assets: 'dist', fallback: 'index.html' }),
        }),
    ],
    // Browsers that know `:dir()`: for older ones Vite writes it as a list of languages, and a chat turned by its `dir` alone keeps
    // its arrows as they were.
    build: { cssTarget: ['chrome120', 'edge120', 'firefox125', 'safari17'] },
    // The pages import the harness and the real chat from `e2e/kit/`, and the packages from source.
    server: { fs: { allow: [page('../../..')] } },
    resolve: {
        // Their bare imports resolve from here, and Svelte is one for the app and for the wrapper.
        dedupe: ['svelte', '@aparte/core', '@aparte/plugin-model-selector', '@aparte/plugin-streaming-markdown', '@aparte/provider-scenario'],
        alias: mode === 'development' ? [
            { find: '@aparte/kit/styles.css', replacement: page('../../../packages/plugins/kit/src/styles/bundle.css') },
            // The sheet it ends with.
            { find: '@aparte/core/styles.css', replacement: page('../../../packages/core/src/styles/bundle.css') },
        ] : [],
        ...(mode === 'development' ? { conditions: ['@aparte-workspace/source', 'svelte', 'module', 'browser', 'development|production'] } : {}),
    },
}));
