/**
 * `dist/index.css`: the kit's rules, then core's, in one file. The order is the cascade, and a page
 * that loads one sheet cannot get it wrong. Then each skin and each palette, a file of its own.
 */
import { readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { build } from 'esbuild';

const here = dirname(dirname(fileURLToPath(import.meta.url)));
const core = join(dirname(createRequire(import.meta.url).resolve('@aparte/core/package.json')), 'dist/index.css');
const options = { bundle: true, minify: true, legalComments: 'none', logLevel: 'warning' };

await build({
    ...options,
    entryPoints: [join(here, 'src/styles/bundle.css')],
    outfile: join(here, 'dist/index.css'),
    alias: { '@aparte/core/styles.css': core },
});
for (const folder of ['skins', 'palettes']) {
    const from = join(here, 'src/styles', folder);
    await build({
        ...options,
        // A skin nests its rules under its attribute; written out, for the browsers that came before.
        supported: { nesting: false },
        entryPoints: readdirSync(from).filter((file) => file.endsWith('.css')).map((file) => join(from, file)),
        outdir: join(here, 'dist', folder),
    });
}
