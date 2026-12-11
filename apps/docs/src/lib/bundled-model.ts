import { existsSync, readFileSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

/**
 * Measures one of the model packages the site installs: the version from its own
 * `package.json` and the weight of the bundled model file, both read at build time —
 * shared so the product page (`pages/models/titler.astro`) and any other page quoting
 * the same figure (the landing) read the installed file once, instead of one page
 * measuring it and the other typing what it once said. `process.cwd()` is the Astro
 * project root (`apps/docs`) however this builds, for the reason `titler.astro` and
 * `index.astro` already give: counting `../` from `import.meta.url` broke the day Astro
 * started prerendering from bundled chunks.
 */
const require = createRequire(pathToFileURL(`${process.cwd()}/`).href);

export interface BundledModel {
    pkg: string;
    languages: string[];
    version: string;
    /** The model file's size on disk, rounded to the nearest KB. */
    kb: number;
}

export function bundled(pkg: string, languages: string[] = []): BundledModel {
    const file = require.resolve(`${pkg}/model`);
    const root = resolve(dirname(file), '..');
    const version: string = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8')).version;
    return { pkg, languages, version, kb: Math.round(statSync(file).size / 1000) };
}

/**
 * A weight to the nearest ten, as `~200`: for the privacy and secrets models, whose own
 * READMEs and model cards count in KiB (196) where the site counts kB (201) — both round to
 * the same figure, so a reader who meets the two does not find a contradiction. Still read
 * from the file: a model that grows moves the figure.
 */
export function roughKb(kb: number): string {
    return `~${Math.round(kb / 10) * 10}`;
}

const LATIN_LANGS = ['en', 'fr', 'es', 'de', 'pt', 'it', 'nl', 'pl', 'sv', 'da', 'fi', 'cs', 'ro', 'no', 'hu', 'hr', 'lt'];

/** The three bundled aparte-titler models the site installs, with the languages each reads. */
export function titlerModels(): { latin: BundledModel; mini: BundledModel; efigsp: BundledModel } {
    return {
        latin: bundled('@aparte/titler-latin', LATIN_LANGS),
        mini: bundled('@aparte/titler-latin-mini', LATIN_LANGS),
        efigsp: bundled('@aparte/titler-efigsp', ['en', 'fr', 'es', 'de', 'pt', 'it']),
    };
}

/**
 * The version of an installed model package that bundles no model file: aparte-product-reader
 * downloads its models (one per language) instead, so it has no `./model` export for `bundled()`
 * to stat, and its `package.json` is not exported either. Read from the folder its entry sits in,
 * walking up to the `package.json` that names it.
 */
export function installedVersion(pkg: string): string {
    let dir = dirname(require.resolve(pkg));
    for (;;) {
        const file = resolve(dir, 'package.json');
        if (existsSync(file)) {
            const json = JSON.parse(readFileSync(file, 'utf8'));
            if (json.name === pkg) return json.version;
        }
        const up = dirname(dir);
        if (up === dir) throw new Error(`installedVersion: no package.json named ${pkg} above ${require.resolve(pkg)}`);
        dir = up;
    }
}
