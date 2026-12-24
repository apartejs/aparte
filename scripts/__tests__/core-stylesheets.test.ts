/**
 * One list of the sheets, for every script that reads them: the kit's, from the bundle it ships,
 * then core's, from the imports of its root. That is the order of the cascade, and a sheet that
 * moves from one package to the other is read all the same.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, it } from 'vitest';
import { askedOfTheKit, coreStylesheets } from '../core-stylesheets.mjs';

const roots: string[] = [];
afterEach(() => { for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true }); });

/** A repository with `core` sheets in core, and the kit's bundle when `kit` is given. */
function repo(core: number, kit?: string): string {
    const root = mkdtempSync(join(tmpdir(), 'aparte-sheets-'));
    roots.push(root);
    mkdirSync(join(root, 'packages/core/src'), { recursive: true });
    writeFileSync(join(root, 'packages/core/src/index.ts'), Array.from({ length: core }, (_, i) => `import './styles/s${i}.css';`).join('\n'));
    if (kit !== undefined) {
        mkdirSync(join(root, 'packages/plugins/kit/src/styles'), { recursive: true });
        writeFileSync(join(root, 'packages/plugins/kit/src/styles/bundle.css'), kit);
    }
    return root;
}

const KIT = "/* @import './not-this.css'; */\n@import './theme.css';\n@import './surface/menu.css';\n@import '@aparte/core/styles.css';\n";

it("the kit's sheets come first, and core's own bundle is not one of them", () => {
    const sheets = coreStylesheets(false, repo(48, KIT));
    expect(sheets.slice(0, 3)).toEqual(['packages/plugins/kit/src/styles/theme.css', 'packages/plugins/kit/src/styles/surface/menu.css', 'packages/core/src/styles/s0.css']);
    expect(sheets).toHaveLength(50);
});

it('with no kit in the tree, the list is core\'s', () => {
    expect(coreStylesheets(false, repo(50))).toHaveLength(50);
});

it('a list that shrank is refused, whichever package lost the sheets', () => {
    expect(() => coreStylesheets(false, repo(47, KIT))).toThrow(/read only 49/);
    expect(() => coreStylesheets(false, repo(60, "@import '@aparte/core/styles.css';"))).toThrow(/no sheet .*kit/);
});

it('the quotes of an import are read either way, and one written another way is refused', () => {
    expect(coreStylesheets(false, repo(50, '@import "./surface/menu.css";\n'))[0]).toBe('packages/plugins/kit/src/styles/surface/menu.css');
    expect(() => coreStylesheets(false, repo(50, "@import './theme.css';\n@import url(./surface/menu.css);"))).toThrow(/url\(\.\/surface\/menu\.css\)/);
});

const kit = (css: string) => ({ path: 'packages/plugins/kit/src/styles/theme.css', css });
const core = (css: string) => ({ path: 'packages/core/src/styles/quote.css', css });

it("core's sheets ask nothing of the kit's: a page may have no kit", () => {
    const asked = askedOfTheKit([
        kit(':root {\n  --aparte-lift: 1px;\n  --aparte-both: 2px;\n}\n@keyframes aparte-slide { to { top: 0 } }'),
        core('/* var(--aparte-lift) */\n.a {\n  --aparte-both: 3px;\n  box-shadow: var(--aparte-lift);\n  margin: var(--aparte-both);\n  animation: aparte-slide 1s;\n}'),
    ]);
    expect(asked.problems).toHaveLength(2);
    expect(asked.problems[0]).toMatch(/quote\.css:4 .*--aparte-lift/);
    expect(asked.problems[1]).toMatch(/quote\.css:6 .*aparte-slide/);
    // With a value of its own to fall back on, core may read it.
    expect(asked.kitOnly.has('--aparte-lift')).toBe(true);
    expect(asked.kitOnly.has('--aparte-both')).toBe(false);
    expect(askedOfTheKit([kit(':root {\n  --aparte-lift: 1px;\n}'), core('.a { box-shadow: var(--aparte-lift, none); }')]).problems).toEqual([]);
});
