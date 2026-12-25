/** A skin is one stylesheet and one attribute: what it draws stays under its name, by day and by night, its code too. */
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, describe, it } from 'vitest';

const at = (path: string): string => fileURLToPath(new URL(path, import.meta.url));
const read = (path: string): string => readFileSync(at(path), 'utf8').replace(/\/\*[^]*?\*\//g, '');
/** `classic` gives back the 1.x, whose code was never in the chat's colours: its own test holds it. */
const skins = readdirSync(at('../styles/skins')).map((file) => file.replace('.css', '')).filter((name) => name !== 'classic');

interface Block { selector: string; body: string }
/** The blocks of a sheet, not those inside them. */
function blocks(css: string): Block[] {
    const found: Block[] = [];
    for (let from = 0, open = css.indexOf('{'); open >= 0; open = css.indexOf('{', from)) {
        let depth = 1, end = open + 1;
        for (; depth; end++) depth += css[end] === '{' ? 1 : css[end] === '}' ? -1 : 0;
        found.push({ selector: css.slice(from, open).trim(), body: css.slice(open + 1, end - 1) });
        from = end;
    }
    return found;
}
const names = (body: string): string[] => [...body.matchAll(/(--aparte-[\w-]+)\s*:/g)].map((m) => m[1]!);
const flat = (body: string): string => body.replace(/\s+/g, ' ').trim();
const CODE = ['keyword', 'string', 'string-expression', 'constant', 'function', 'link'].map((token) => `--aparte-code-token-${token}`);

const { tokens } = JSON.parse(read('../../../../../apps/docs/src/data/frozen-surface.json')) as { tokens: string[] };
const dark = blocks(read('../../../../core/src/styles/theme.css')).find((block) => block.selector.startsWith(':where([data-aparte-theme="dark"])'))!;

it('reads every skin of the folder', () => {
    expect(skins.length).toBeGreaterThanOrEqual(7);
    expect(names(dark.body).length, "core's dark values are read").toBeGreaterThan(25);
});

describe.each(skins)('%s', (name) => {
    const css = read(`../styles/skins/${name}.css`);
    const own = `[data-aparte-skin="${name}"]`;
    const all = blocks(css).flatMap((block) => (/^@(media|supports|container)/.test(block.selector) ? blocks(block.body).map((inside) => ({ ...inside, within: block.selector })) : [{ ...block, within: '' }]));
    const day = all.find((block) => block.selector.startsWith(`:where(${own}, ${own} [data-aparte-theme="light"])`));
    const nights = all.filter((block) => block.selector.startsWith(`:where(${own}[data-aparte-theme="dark"]`) || block.within.includes('prefers-color-scheme'));
    /** With no light of its own, or no dark: the one set of values holds whatever the theme around it. */
    const only = all.find((block) => block.selector.startsWith(`:where(${own}, ${own} [data-aparte-theme])`));

    it('draws under its own attribute alone', () => {
        expect(all.length).toBeGreaterThan(2);
        for (const { selector } of all) {
            if (selector.startsWith('@keyframes')) expect(selector).toMatch(/^@keyframes aparte-skin-/);
            if (selector.startsWith('@keyframes') || selector === own) continue;
            // The values: one element's weight, and each way in is by the attribute.
            const [, list] = /^:where\((.+)\):not\(aparte-none\)$/s.exec(selector) ?? [];
            expect(list, selector).toBeDefined();
            for (const one of list!.split(/,\s(?![^(]*\))/)) expect(one, selector).toContain(own);
        }
        expect(css.match(/data-aparte-skin="[^"]*"/g)!.filter((one) => one !== `data-aparte-skin="${name}"`)).toEqual([]);
    });

    it('names public settings, and its own', () => {
        const used = [...new Set([...css.matchAll(/--aparte-[\w-]+/g)].map((m) => m[0]))];
        const mine = names(css).filter((one) => one.startsWith('--aparte-skin-'));
        expect(used.filter((one) => !tokens.includes(one) && !one.startsWith('--aparte-code-') && !mine.includes(one))).toEqual([]);
    });

    it('has its colours by day and by night, those of code included', () => {
        if (only) {
            // What it left out would come from the machine, in the other light: with its colours, or worked out from them.
            const said = all.filter((block) => block.selector.startsWith(`:where(${own}, ${own} `)).flatMap((block) => names(block.body));
            expect(names(dark.body).filter((one) => !said.includes(one))).toEqual([]);
            // Its light is its own, until a palette brings the other one.
            expect(all.filter((block) => /color-scheme: (light|dark);/.test(block.body)).map((block) => /:not\(\[data-aparte-palette\], \[data-aparte-palette\] \*\)/.test(block.selector))).toEqual([true]);
            expect(names(only.body)).toEqual(expect.arrayContaining(CODE));
            return;
        }
        expect(nights, 'by the attribute, and by the machine').toHaveLength(2);
        expect(flat(nights[0]!.body)).toBe(flat(nights[1]!.body));
        expect(names(day!.body).sort()).toEqual(names(nights[0]!.body).sort());
        expect(names(day!.body)).toEqual(expect.arrayContaining(CODE));
    });
});
