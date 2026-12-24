/**
 * One list of the sheets, for every script that reads them: the kit's, from the bundle it ships,
 * then core's, from the imports of its root. That is the order of the cascade, and a sheet that
 * moves from one package to the other is read all the same.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, it } from 'vitest';
import { coreStylesheets } from '../core-stylesheets.mjs';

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
