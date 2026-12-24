// No `vite-plugin-dts` here.
//
// It rolled declarations up into `dist/index.d.ts`, and the `tsc -b
// --emitDeclarationOnly` in the build script then wrote per-file declarations into
// the SAME directory and overwrote it. Every package paid the rollup cost on every
// build for output that was thrown away, and two writers raced on one directory.
// `tsc` is the surviving producer — it is the one whose output actually ships.
import { defineConfig } from 'vite';
import { resolve, dirname } from 'path';
import { fileURLToPath } from 'url';
import { shortNamesPlugin } from './scripts/short-names.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));

export default defineConfig({
    plugins: [
        // The one name the bundler of an app cannot shorten for us: a property's.
        shortNamesPlugin(resolve(__dirname, 'src')),
    ],

    build: {
        emptyOutDir: true, // Clean dist folder before building
        outDir: resolve(__dirname, 'dist'), // Output in project root
        lib: {
            // The browser build (registers Web Components) and a
            // Node/SSR-safe build (no HTMLElement classes) resolved via the
            // `node` export condition. Both reach the same module files.
            entry: {
                index: resolve(__dirname, 'src/index.ts'),
                'index.node': resolve(__dirname, 'src/index.node.ts'),
                // The icon set, on its own so a consumer who never imports it pays nothing.
                icons: resolve(__dirname, 'src/icons.ts'),
                // The logic without a page, compiled without the DOM library (`tsconfig.logic.json`).
                logic: resolve(__dirname, 'src/logic.ts'),
                // The root and every element, and the elements by themselves, defined by who names them.
                all: resolve(__dirname, 'src/all.ts'),
                elements: resolve(__dirname, 'src/elements.ts'),
                'elements.node': resolve(__dirname, 'src/elements.node.ts'),
                // What a chart or a diagram reads of the chat's look.
                drawing: resolve(__dirname, 'src/drawing.ts'),
                // What mounts a kit's components: a kit of classes never loads it.
                kit: resolve(__dirname, 'src/kit.ts'),
            },
            name: 'AparteCore',
            fileName: (_format, entryName) => `${entryName}.js`, // index.js / index.node.js
            formats: ['es']
        },
        target: 'es2022',
        // Ship readable ESM — consumers' bundlers tree-shake + minify.
        minify: false,
        // The stylesheet is the exception: `minify: false` also switched CSS minification
        // off, and dist/index.css shipped at 368 kB raw / 98 kB gzip — its comments are
        // most of it — where the minified sheet is 142 kB / 21 kB. A bundler minifies
        // either way; a page that links the file directly (a CDN, the vanilla-dist
        // example) paid five times the weight (Lighthouse on the chat site, 2026-09-05).
        cssMinify: true,
        sourcemap: true,
        reportCompressedSize: false,
        rollupOptions: {
            // The one dependency, first-party: the agent loop is engine's, and it must
            // ship once — as `@aparte/engine`, not inlined into core's bundle. Anything
            // else would be inlined, which is what `check:bundle-entries` reads the
            // built bytes for.
            external: ['@aparte/engine'],
            output: {
                // One published file per source module. A consumer's bundler drops the FILES an
                // app does not reach; inside a file it keeps whatever it cannot prove unused, so
                // one helper taken from a shared chunk brought the client and the config with it.
                // `sideEffects` names the root alone: a module that acts on import would be
                // dropped, which is why the elements are defined by calls (`src/elements.ts`).
                preserveModules: true,
                preserveModulesRoot: resolve(__dirname, 'src'),
                assetFileNames: (assetInfo) => {
                    if (assetInfo.name && assetInfo.name.endsWith('.css')) return 'index.css';
                    return assetInfo.name || '[name][extname]';
                }
            }
        }
    }
});
