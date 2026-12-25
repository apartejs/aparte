/** `skins/classic.css`, the look of the 1.x, sets names an app may set itself, and gives back every measure that moved. */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';

const read = (path: string): string => readFileSync(fileURLToPath(new URL(path, import.meta.url)), 'utf8').replace(/\/\*[^]*?\*\//g, '');
const css = read('../styles/skins/classic.css');
const names = [...new Set([...css.matchAll(/(--aparte-[\w-]+)\s*:/g)].map((m) => m[1]!))];

it('sets public names, and no other', () => {
    const { tokens } = JSON.parse(read('../../../../../apps/docs/src/data/frozen-surface.json')) as { tokens: string[] };
    expect(names.length, 'the sheet is read').toBeGreaterThan(120);
    expect(names.filter((name) => !tokens.includes(name))).toEqual([]);
});

it('puts a reader\'s message back on the left, under its name, and an avatar back in its square', () => {
    const value = (name: string): string | undefined => css.match(new RegExp(`${name}:\\s*([^;]+);`))?.[1];
    expect(value('--aparte-message-user-align')).toBe('flex-start');
    expect(value('--aparte-message-user-header')).toBe('flex');
    expect(value('--aparte-avatar-radius-ratio')).toBe('0.28');
    expect(value('--aparte-btn-padding')).toBe('var(--aparte-space-2) var(--aparte-space-3)');
});

it('draws each block of colours with the same names, by day and by night', () => {
    const block = (at: string): string[] => [...css.slice(css.indexOf(at)).split('}')[0]!.matchAll(/(--aparte-[\w-]+)\s*:/g)].map((m) => m[1]!).sort();
    const day = block(':where([data-aparte-skin="classic"], [data-aparte-skin="classic"] [data-aparte-theme="light"])');
    expect(day.length).toBeGreaterThan(25);
    expect(block(':where([data-aparte-skin="classic"][data-aparte-theme="dark"]')).toEqual(day);
    expect(block(':where(html[data-aparte-skin="classic"]:not([data-aparte-theme])')).toEqual(day);
});
