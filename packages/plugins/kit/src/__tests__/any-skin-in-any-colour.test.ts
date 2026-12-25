/**
 * A skin keeps its shape in any colour. The colours are its first blocks, and nothing after them writes one: what it
 * draws reads the public variables, so an app that sets those, or a palette, recolours all of it. A palette is values
 * alone, the same names in each, by day and by night.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const at = (path: string): string => fileURLToPath(new URL(path, import.meta.url));
const read = (path: string): string => readFileSync(at(path), 'utf8').replace(/\/\*[^]*?\*\//g, '');
const files = (folder: string): string[] => readdirSync(at(folder)).map((file) => file.replace('.css', ''));
const skins = files('../styles/skins');
const palettes = files('../styles/palettes');

interface Block { selector: string; body: string }
/** The blocks of a sheet, those of its media queries opened. */
function blocks(css: string): Block[] {
    const found: Block[] = [];
    for (let from = 0, open = css.indexOf('{'); open >= 0; open = css.indexOf('{', from)) {
        let depth = 1, end = open + 1;
        for (; depth; end++) depth += css[end] === '{' ? 1 : css[end] === '}' ? -1 : 0;
        const block = { selector: css.slice(from, open).trim(), body: css.slice(open + 1, end - 1) };
        found.push(...(/^@(media|supports)/.test(block.selector) ? blocks(block.body) : [block]));
        from = end;
    }
    return found;
}
const values = (body: string): Map<string, string> => new Map([...body.matchAll(/(--aparte-[\w-]+)\s*:\s*([^;]+);/g)].map((m) => [m[1]!, m[2]!.trim()]));
/** The blocks a skin gives its colours in: they set the ground, `--aparte-bg`, and are the only ones to. */
const isColours = (block: Block): boolean => values(block.body).has('--aparte-bg');

const COLOUR = /#[0-9a-f]{3,8}\b|\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\((?!\s*from\b)[^()]*(?:\([^()]*\)[^()]*)*\)/gi;
/** Black and white, at any strength: a shadow and a gleam are nobody's brand. */
const isNeutral = (colour: string): boolean => /^#(?:0{3,4}|f{3,4}|(?:0{6}|f{6})(?:[0-9a-f]{2})?)$/i.test(colour) || /^rgba?\(\s*(?:0[ ,]+0[ ,]+0|255[ ,]+255[ ,]+255)\b/i.test(colour);
const written = (css: string): string[] => [...css.matchAll(COLOUR)].map((m) => m[0]).filter((colour) => !isNeutral(colour));

it('reads every skin and every palette', () => {
    expect(skins.length).toBeGreaterThanOrEqual(8);
    expect(palettes.length).toBeGreaterThanOrEqual(10);
});

describe.each(skins)('%s', (name) => {
    const all = blocks(read(`../styles/skins/${name}.css`));
    const colours = all.filter(isColours), shape = all.filter((block) => !isColours(block));

    it('writes no colour outside the blocks of its colours', () => {
        expect(colours.length).toBeGreaterThan(0);
        expect(written(colours.map((block) => block.body).join('\n')).length, 'the colours are found where they are').toBeGreaterThan(8);
        expect(shape.flatMap((block) => written(block.body).map((colour) => `${colour} in ${block.selector.slice(0, 60)}`))).toEqual([]);
        // Nor sets again, on the chat itself, one of the colours a palette or an app gives: theirs would not arrive.
        const theirs = [...values(blocks(read(`../styles/palettes/${palettes[0]}.css`))[0]!.body).keys()];
        const anchored = shape.filter((block) => block.selector.startsWith(':where('));
        expect(anchored.flatMap((block) => [...values(block.body).keys()]).filter((variable) => theirs.includes(variable))).toEqual([]);
    });

    it('sets no colour a palette leaves as it was', () => {
        const palette = [...values(blocks(read(`../styles/palettes/${palettes[0]}.css`))[0]!.body).keys()];
        const literal = colours.flatMap((block) => [...values(block.body)].filter(([, value]) => written(value).length > 0).map(([variable]) => variable));
        expect(literal.length).toBeGreaterThan(8);
        expect([...new Set(literal)].filter((variable) => !palette.includes(variable))).toEqual([]);
    });
});

describe.each(palettes)('%s', (name) => {
    const css = read(`../styles/palettes/${name}.css`), own = `[data-aparte-palette="${name}"]`;
    const [day, night, system, ...more] = blocks(css);

    it('is values alone, by day, by night and by the machine', () => {
        expect(more).toEqual([]);
        expect([...css.matchAll(/data-aparte-palette="([^"]*)"/g)].every((m) => m[1] === name)).toBe(true);
        const names = [...values(day!.body).keys()];
        expect([...values(night!.body).keys()]).toEqual(names);
        expect(system!.body.replace(/\s+/g, ' ')).toBe(night!.body.replace(/\s+/g, ' '));
        for (const { body } of [day!, night!]) expect(body.replace(/\s*--aparte-[\w-]+\s*:[^;{}]+;/g, '').trim(), 'nothing but variables').toBe('');
        // Every colour has its source in its first lines.
        expect(readFileSync(at(`../styles/palettes/${name}.css`), 'utf8')).toMatch(/^\/\*[^]*?\*\//);
    });

    it('has the names every other one has', () => {
        expect([...values(day!.body).keys()]).toEqual([...values(blocks(read(`../styles/palettes/${palettes[0]}.css`))[0]!.body).keys()]);
    });

    it('weighs more than a skin and less than a class of the app', () => {
        for (const { selector } of [day!, night!, system!]) {
            const [, list] = /^:where\(([^]+)\):not\(aparte-none aparte-none\)$/.exec(selector) ?? [];
            expect(list, selector).toBeDefined();
            expect(list).toContain(own);
        }
    });
});
