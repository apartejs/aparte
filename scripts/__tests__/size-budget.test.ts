/**
 * What the size budget measures: a package's weight, not how many files it is cut into, and
 * what a page loads to draw a chat apart from what it asks for later.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { overCeiling, packageWeight, scenarioWeight } from '../check-size-budget.mjs';

const KB = 1024;
const temps: string[] = [];
const temp = () => {
    const dir = mkdtempSync(join(tmpdir(), 'aparte-size-'));
    temps.push(dir);
    return dir;
};
afterEach(() => {
    for (const dir of temps.splice(0)) rmSync(dir, { recursive: true, force: true });
});

/** At least `bytes` of text shaped like code: many repeated words, and names no compressor can guess. */
function code(bytes: number, seed = 'a'): string {
    let out = '';
    for (let i = 0; out.length < bytes; i++) {
        const name = createHash('sha256').update(`${seed}${i}`).digest('hex').slice(0, 12);
        out += `export function f${name}(value) { return value === undefined ? null : value + ${i}; }\n`;
    }
    return out;
}

describe('packageWeight', () => {
    it('the same code cut in ten files weighs the same', () => {
        const text = code(200 * KB);
        const [whole, cut] = [temp(), temp()];
        writeFileSync(join(whole, 'index.js'), text);
        mkdirSync(join(cut, 'deep'));
        const part = Math.ceil(text.length / 10);
        for (let i = 0; i < 10; i++) writeFileSync(join(cut, i % 2 ? 'deep' : '.', `part-${i}.js`), text.slice(i * part, (i + 1) * part));
        const [one, ten] = [packageWeight(whole).js, packageWeight(cut).js];
        expect(one).toBeGreaterThan(20 * KB);
        expect(Math.abs(ten - one) / one).toBeLessThan(0.01);
    });

    it('counts the JavaScript and the CSS apart, and nothing a browser does not load', () => {
        const dir = temp();
        writeFileSync(join(dir, 'index.css'), '.a { color: red }');
        writeFileSync(join(dir, 'index.d.ts'), code(20 * KB));
        writeFileSync(join(dir, 'index.js.map'), code(20 * KB));
        const { js, css } = packageWeight(dir);
        expect(js).toBe(0);
        expect(css).toBeGreaterThan(0);
        expect(css).toBeLessThan(KB);
    });

    it('counts one skin and one palette, the heaviest, since a page wears one of each', () => {
        const dir = temp();
        mkdirSync(join(dir, 'skins'));
        writeFileSync(join(dir, 'index.css'), code(20 * KB));
        const plain = packageWeight(dir).css;
        writeFileSync(join(dir, 'skins', 'heavy.css'), code(20 * KB, 'heavy'));
        const one = packageWeight(dir).css;
        for (const name of ['light', 'other']) writeFileSync(join(dir, 'skins', `${name}.css`), code(10 * KB, name));
        expect(one).toBeGreaterThan(plain * 1.5);
        expect(packageWeight(dir).css).toBe(one);
        // And one palette over it.
        mkdirSync(join(dir, 'palettes'));
        for (const name of ['nord', 'sand']) writeFileSync(join(dir, 'palettes', `${name}.css`), code(10 * KB, name));
        expect(packageWeight(dir).css).toBeGreaterThan(one * 1.1);
        expect(packageWeight(dir).css).toBeLessThan(one * 1.4);
    });
});

describe('scenarioWeight', () => {
    it('what an import() brings is not in the first weight', async () => {
        const dir = temp();
        const later = join(dir, 'later.js');
        writeFileSync(later, code(50 * KB));
        const { first, later: after } = await scenarioWeight(`import(${JSON.stringify(later)}).then((m) => console.log(m));`);
        expect(first).toBeLessThan(KB);
        expect(after).toBeGreaterThan(5 * KB);
    });

    it('what an import brings is', async () => {
        const dir = temp();
        const now = join(dir, 'now.js');
        writeFileSync(now, code(50 * KB));
        const { first, later } = await scenarioWeight(`import * as m from ${JSON.stringify(now)}; console.log(m);`);
        expect(first).toBeGreaterThan(5 * KB);
        expect(later).toBe(0);
    });

    it('a file nothing that loads asks for is not in the later weight', async () => {
        const dir = temp();
        const [later, unused] = [join(dir, 'later.js'), join(dir, 'unused.js')];
        writeFileSync(later, code(50 * KB));
        writeFileSync(unused, `export const used = 'used'; export const unused = () => import('./later.js');`);
        const { first, later: after } = await scenarioWeight(`import { used } from ${JSON.stringify(unused)}; console.log(used);`);
        expect(first).toBeLessThan(KB);
        expect(after).toBe(0);
    });

    it('says which modules the first weight is made of, the heaviest first', async () => {
        const dir = temp();
        const [heavy, light, later] = ['heavy.js', 'light.js', 'later.js'].map((name) => join(dir, name));
        writeFileSync(heavy, code(20 * KB));
        writeFileSync(light, code(5 * KB, 'b'));
        writeFileSync(later, code(50 * KB, 'c'));
        const { modules } = await scenarioWeight(`import * as light from ${JSON.stringify(light)};
import * as heavy from ${JSON.stringify(heavy)};
console.log(light, heavy, import(${JSON.stringify(later)}));`);
        expect(modules.map(({ file }) => file.split('/').pop()).slice(0, 2)).toEqual(['heavy.js', 'light.js']);
        expect(modules.some(({ file }) => file.endsWith('later.js'))).toBe(false);
        expect(modules[0]!.bytes).toBeGreaterThan(modules[1]!.bytes);
    });

    it('an app measured with another root for core has it everywhere, a plugin included', async () => {
        const dir = temp();
        const plugin = join(dir, 'plugin.js');
        writeFileSync(plugin, `import { part } from '@aparte/core'; console.log(part);`);
        const source = `import { part } from '@aparte/core'; import ${JSON.stringify(plugin)}; console.log(part);`;
        const { modules, first } = await scenarioWeight(source, { core: `export const part = 'the part of core that is measured';` });
        expect(first).toBeLessThan(KB);
        expect(modules.some(({ file }) => file.includes('packages/core/'))).toBe(false);
    });
});

describe('overCeiling', () => {
    it('holds what loads first and what follows, each to its own number', () => {
        const ceiling = { first: 1000, later: 100 };
        expect(overCeiling('chat', { first: 1000, later: 100 }, ceiling)).toEqual([]);
        expect(overCeiling('chat', { first: 1001, later: 0 }, ceiling)).toEqual([expect.stringMatching(/`chat`.*to draw.*\+1 bytes/)]);
        expect(overCeiling('chat', { first: 0, later: 103 }, ceiling)).toEqual([expect.stringMatching(/`chat`.*later.*\+3 bytes/)]);
    });

    it('a scenario with no ceiling, or half of one, is a problem', () => {
        expect(overCeiling('chat', { first: 10, later: 0 }, undefined)).toHaveLength(1);
        expect(overCeiling('chat', { first: 10, later: 0 }, { first: 20 })).toHaveLength(1);
    });
});
