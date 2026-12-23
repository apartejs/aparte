/**
 * A sheet with a brace too few still loads: esbuild says nothing and the browser drops the rest,
 * while an app that runs it through Tailwind stops building.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { coreRoot } from './read-stylesheet';

const styles = join(coreRoot(), 'src/styles');
const sheets = readdirSync(styles, { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.css'));

it('reads them all', () => { expect(sheets.length).toBeGreaterThan(40); });

it.each(sheets)('%s', (sheet) => {
    // Comments and strings may hold a brace of their own.
    const css = readFileSync(join(styles, sheet), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/"[^"\n]*"|'[^'\n]*'/g, '');
    let depth = 0;
    for (const char of css) {
        if (char === '{') depth++;
        else if (char === '}') depth--;
        expect(depth, 'closed once too often').toBeGreaterThanOrEqual(0);
    }
    expect(depth, 'left open').toBe(0);
});
