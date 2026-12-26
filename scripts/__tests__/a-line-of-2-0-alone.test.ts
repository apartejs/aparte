/**
 * A page that writes one line of 2.0 and nothing else of core has its elements in 1.x: in 2.0 that line defines them,
 * and here it is core's root that does. A bundler drops a module whose functions do nothing, and core with it, unless
 * the package says that importing it acts. Vite and Rollup shipped such a page empty. Run after a build.
 */
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';

const kit = resolve(dirname(fileURLToPath(import.meta.url)), '../../packages/plugins/kit');
const { build } = await import(pathToFileURL(createRequire(join(kit, 'package.json')).resolve('vite')).href) as typeof import('vite');

/** What Vite makes of a page that holds `code`, resolved as from an app that installed the packages. */
async function bundled(code: string): Promise<string> {
    const entry = join(kit, '__a-page.js');
    const made = await build({
        root: kit, configFile: false, logLevel: 'silent',
        plugins: [{ name: 'the-page', resolveId: (id) => (id === entry ? id : null), load: (id) => (id === entry ? code : null) }],
        build: { write: false, minify: false, rollupOptions: { input: entry } },
    });
    return [made].flat().flatMap((one) => ('output' in one ? one.output : [])).map((file) => ('code' in file ? file.code : '')).join('\n');
}

describe('a line of 2.0, alone on a page of 1.x', () => {
    for (const [name, code] of [
        ['defineLauncher() of @aparte/core/elements', "import { defineLauncher } from '@aparte/core/elements';\ndefineLauncher();"],
        ['@aparte/core/all', "import '@aparte/core/all';"],
        ['setupAparteKit() of @aparte/kit', "import { setupAparteKit } from '@aparte/kit';\nsetupAparteKit();"],
    ] as const) {
        it(`${name} brings the elements`, async () => {
            expect(await bundled(code)).toContain('customElements.define');
        }, 60_000);
    }
});
