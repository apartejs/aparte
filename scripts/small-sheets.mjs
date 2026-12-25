/**
 * A Vite plugin for a package that puts its own sheet on the page (`import css from './x.css?raw'`).
 *
 * Read raw, the sheet goes in the published JavaScript as a string: comments, blank lines and all. An app's
 * bundler minifies its code and its style sheets, and never a string, so every visitor downloaded what was
 * written for who reads the source. The build takes it out here; the source, and the tests that read it,
 * keep it. The rules are written as they are: no browser is named, so nothing is lowered.
 */
import { readFile } from 'node:fs/promises';
import { transformWithEsbuild } from 'vite';

export function smallSheets() {
    return {
        name: 'aparte-small-sheets',
        // Before Vite's own `?raw`, which hands the file over as it is.
        enforce: 'pre',
        async load(id) {
            if (!id.endsWith('.css?raw')) return null;
            const file = id.slice(0, -'?raw'.length);
            this.addWatchFile(file);
            const { code } = await transformWithEsbuild(await readFile(file, 'utf8'), file, { loader: 'css', minify: true, sourcemap: false, target: 'esnext' });
            return `export default ${JSON.stringify(code.trim())};`;
        },
    };
}
