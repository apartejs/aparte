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

const __dirname = dirname(fileURLToPath(import.meta.url));

export default defineConfig({
    plugins: [],
    build: {
        emptyOutDir: true,
        outDir: resolve(__dirname, 'dist'),
        lib: {
            entry: {
                index: resolve(__dirname, 'src/index.ts'),
                // The presets one by one (`/presets`): an app that names one leaves the others out.
                vendors: resolve(__dirname, 'src/vendors.ts'),
            },
            name: 'AparteProviderOpenAICompat',
            fileName: (_format, entryName) => `${entryName}.js`,
            formats: ['es'],
        },
        target: 'es2022',
        minify: false,
        sourcemap: true,
        reportCompressedSize: false,
        rollupOptions: {
            // @aparte/core is an (optional) peer — never bundle it.
            external: [/^@aparte\/core(\/|$)/],
            // A file per module: joined in one, `presets` becomes an object holding all nine.
            output: { preserveModules: true, preserveModulesRoot: resolve(__dirname, 'src') },
        },
    },
});
