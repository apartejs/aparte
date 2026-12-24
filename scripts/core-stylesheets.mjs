/**
 * The sheets core ships, in the order `packages/core/src/index.ts` imports them.
 *
 * That order IS the cascade — it is the order a browser sees — so anything reasoning
 * about core's CSS has to read them in it, concatenated: the anchored token layer lives
 * in `theme.css` while its responsive overrides live in `responsive.css`, and a reader
 * that took one file at a time would judge half a rule.
 *
 * DERIVED, not listed. Two readers used to keep a copy of this list by hand and both
 * drifted the moment a sheet was added: the derived-var guard had the two primitive
 * sheets but not `display/icon.css`, and the docs' variable generator had neither — so
 * 269 lines of declarations were missing from the public reference and nobody was told.
 * A list that must be kept equal to an import block is a list that will not be. Reading
 * the import block removes the possibility.
 */
import { existsSync, readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

/** A floor, not decoration: a corpus that silently shrinks is the failure worth catching. */
const SHEET_FLOOR = 50;

/** The kit's sheets, as its bundle imports them; core's own bundle, which it imports last, is read below. */
function kitStylesheets(root) {
    const bundle = resolve(root, 'packages/plugins/kit/src/styles/bundle.css');
    if (!existsSync(bundle)) return [];
    const css = readFileSync(bundle, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    const names = [...css.matchAll(/@import\s+'\.\/([^']+\.css)'/g)].map((m) => `packages/plugins/kit/src/styles/${m[1]}`);
    if (!names.length) throw new Error('[core-stylesheets] no sheet read from the kit, though it has a bundle.css: its imports are written another way.');
    return names;
}

/**
 * @param {boolean} [absolute] - absolute paths (default), or repo-relative for messages.
 * @param {string} [root] - the repo root, when the caller's is not this file's.
 *   Astro bundles a page's frontmatter into `dist/.prerender`, so a landing page importing
 *   this module resolves `import.meta.url` to a directory where `packages/` does not exist.
 *   It still wants the RULE — the import order of `index.ts` — so it passes its own root
 *   rather than re-implementing the parse. That re-implementation is the failure this
 *   module exists to prevent: five readers each kept their own list and every one drifted.
 * @returns {string[]} the kit's sheets, then every `.css` core's `index.ts` imports, in import order:
 *   the cascade of the one file the kit ships.
 */
export function coreStylesheets(absolute = true, root = ROOT) {
    const entry = readFileSync(resolve(root, 'packages/core/src/index.ts'), 'utf8');
    const own = [...entry.matchAll(/^import\s+'\.\/([^']+\.css)';/gm)].map((m) => `packages/core/src/${m[1]}`);
    const rel = [...kitStylesheets(root), ...own];
    if (rel.length < SHEET_FLOOR) {
        throw new Error(
            `[core-stylesheets] read only ${rel.length} sheet imports from packages/core/src/index.ts and the kit's bundle.css, ` +
                `floor is ${SHEET_FLOOR}. Either the imports moved out of that file, or the matcher broke — ` +
                `both mean every reader downstream is now judging a fraction of the CSS.`,
        );
    }
    return rel.map((p) => (absolute ? resolve(root, p) : p));
}
