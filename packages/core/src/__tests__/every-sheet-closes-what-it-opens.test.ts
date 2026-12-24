/**
 * A sheet with a brace too few still loads: esbuild says nothing and the browser drops the rest,
 * while an app that runs it through Tailwind stops building.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { styleDirs } from './read-stylesheet';

const sheets = styleDirs().flatMap((dir) => readdirSync(dir, { recursive: true, encoding: 'utf8' })
    .filter((f) => f.endsWith('.css')).map((f) => ({ name: f, path: join(dir, f) })));

it('reads them all', () => { expect(sheets.length).toBeGreaterThan(40); });

it.each(sheets)('$name', ({ path }) => {
    // Comments and strings may hold a brace of their own.
    const css = readFileSync(path, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/"[^"\n]*"|'[^'\n]*'/g, '');
    let depth = 0;
    for (const char of css) {
        if (char === '{') depth++;
        else if (char === '}') depth--;
        expect(depth, 'closed once too often').toBeGreaterThanOrEqual(0);
    }
    expect(depth, 'left open').toBe(0);
});
