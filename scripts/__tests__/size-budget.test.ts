/**
 * What the size budget measures: a package's weight, not how many files it is cut into, and
 * what a page loads to draw a chat apart from what it asks for later.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { packageWeight, scenarioWeight } from '../check-size-budget.mjs';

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
});
