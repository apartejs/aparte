import { defineConfig } from 'vite';
import { resolve, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));

// The script alone: `scripts/sheets.mjs` writes the two stylesheets, once core's is built.
export default defineConfig({
    build: {
        emptyOutDir: true,
        outDir: resolve(__dirname, 'dist'),
        lib: {
            entry: {
                index: resolve(__dirname, 'src/index.ts'),
                browser: resolve(__dirname, 'src/browser.ts'),
                // Where there is no page: the `node` condition points at it.
                'index.node': resolve(__dirname, 'src/index.node.ts'),
            },
            fileName: (_format, entryName) => `${entryName}.js`,
            formats: ['es'],
        },
        target: 'es2022',
        minify: false,
        sourcemap: true,
        reportCompressedSize: false,
        rollupOptions: { external: ['@aparte/core', '@aparte/core/browser'] },
    },
});
