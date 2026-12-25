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

/**
 * Names our sheets say to themselves, and no setting of an app's: the fill a native button works its
 * ink out from. No page offers them, nothing freezes them.
 */
export const BETWEEN_SHEETS = new Set(['--aparte-n-fill']);

/** The kit's sheets, as its bundle imports them: those before core's own bundle, which is read below, and those after. */
function kitStylesheets(root) {
    const bundle = resolve(root, 'packages/plugins/kit/src/styles/bundle.css');
    if (!existsSync(bundle)) return [[], []];
    const css = readFileSync(bundle, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    const [before, after] = [[], []];
    let names = before;
    // Each import is read, or refused: a sheet skipped in silence is a sheet nothing judges.
    for (const [line, , path] of css.matchAll(/@import\s+(?:(['"])(.+?)\1)?[^;]*;?/g)) {
        if (path === '@aparte/core/styles.css') { names = after; continue; }
        if (!path?.startsWith('./')) throw new Error(`[core-stylesheets] the kit's bundle.css has an import this cannot read: ${line}`);
        names.push(`packages/plugins/kit/src/styles/${path.slice(2)}`);
    }
    if (!before.length) throw new Error('[core-stylesheets] no sheet read from the kit, though it has a bundle.css.');
    return [before, after];
}

/**
 * @param {boolean} [absolute] - absolute paths (default), or repo-relative for messages.
 * @param {string} [root] - the repo root, when the caller's is not this file's.
 *   Astro bundles a page's frontmatter into `dist/.prerender`, so a landing page importing
 *   this module resolves `import.meta.url` to a directory where `packages/` does not exist.
 *   It still wants the RULE — the import order of `index.ts` — so it passes its own root
 *   rather than re-implementing the parse. That re-implementation is the failure this
 *   module exists to prevent: five readers each kept their own list and every one drifted.
 * @returns {string[]} the kit's sheets, every `.css` core's `index.ts` imports, then the kit's signature,
 *   in import order: the cascade of the one file the kit ships.
 */
export function coreStylesheets(absolute = true, root = ROOT) {
    const entry = readFileSync(resolve(root, 'packages/core/src/index.ts'), 'utf8');
    const own = [...entry.matchAll(/^import\s+'\.\/([^']+\.css)';/gm)].map((m) => `packages/core/src/${m[1]}`);
    const [before, after] = kitStylesheets(root);
    const rel = [...before, ...own, ...after];
    if (rel.length < SHEET_FLOOR) {
        throw new Error(
            `[core-stylesheets] read only ${rel.length} sheet imports from packages/core/src/index.ts and the kit's bundle.css, ` +
                `floor is ${SHEET_FLOOR}. Either the imports moved out of that file, or the matcher broke — ` +
                `both mean every reader downstream is now judging a fraction of the CSS.`,
        );
    }
    return rel.map((p) => (absolute ? resolve(root, p) : p));
}

/**
 * What core's sheets ask of the kit's: a variable, or a motion, that only the kit declares. On a
 * page with no kit it is nothing, and the declaration is dropped in silence.
 *
 * @param {{path: string, css: string}[]} sheets - every sheet, by its path in the repository.
 * @returns {{problems: string[], kitOnly: Set<string>}} what to correct, and the variables the kit alone declares.
 */
export function askedOfTheKit(sheets) {
    // Comments go, their lines stay: a message says where.
    const all = sheets.map(({ path, css }) => ({ path, css: css.replace(/\/\*[\s\S]*?\*\//g, (note) => note.replace(/[^\n]/g, ' ')) }));
    const [kit, core] = [all.filter((s) => s.path.startsWith('packages/plugins/kit/')), all.filter((s) => s.path.startsWith('packages/core/'))];
    const alone = (matcher) => {
        const names = (list) => new Set(list.flatMap((s) => [...s.css.matchAll(matcher)].map((m) => m[1])));
        const ofCore = names(core);
        return new Set([...names(kit)].filter((name) => !ofCore.has(name)));
    };
    const kitOnly = alone(/(?<![\w-])(--aparte-[\w-]+)\s*:/g);
    const motions = alone(/@keyframes\s+([\w-]+)/g);
    const problems = [];
    for (const { path, css } of core) {
        const line = (at) => css.slice(0, at).split('\n').length;
        for (const m of css.matchAll(/var\(\s*(--aparte-[\w-]+)\s*\)/g)) {
            if (kitOnly.has(m[1])) problems.push(`${path}:${line(m.index)}  ${m[1]} is declared by the kit alone: a page with no kit loses it. Declare it in core, or give it a fallback here.`);
        }
        for (const m of css.matchAll(/animation(?:-name)?:\s*([\w-]+)/g)) {
            if (motions.has(m[1])) problems.push(`${path}:${line(m.index)}  @keyframes ${m[1]} is declared by the kit alone: a page with no kit does not move.`);
        }
    }
    return { problems, kitOnly };
}
