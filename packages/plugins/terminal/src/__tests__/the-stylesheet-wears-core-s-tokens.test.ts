/**
 * The plugin's stylesheet draws only what is its own, with core's tokens.
 *
 * Every class it styles is `aparte-terminal-*`; every colour is a token core declares, or one of the
 * plugin's ten, read with core's behind it, so a theme that moves the ink of an error moves the red of
 * a command. A text is never laid on a colour it could be lost in.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { TERMINAL_STYLES } from '../styles.js';

/** A file of the repo, from either working directory (repo root, or the package). */
function read(relative: string): string {
    for (let dir = process.cwd(), i = 0; i < 6; i++, dir = dirname(dir)) {
        try {
            return readFileSync(join(dir, relative), 'utf8');
        } catch { /* keep walking */ }
    }
    throw new Error(`${relative} not found from ${process.cwd()}`);
}

const raw = read('packages/plugins/terminal/src/terminal.css');
const css = raw.replace(/\/\*[\s\S]*?\*\//g, ' ');
const declared = new Set([...read('packages/core/src/styles/theme.css').matchAll(/(--aparte-[\w-]+)\s*:/g)].map((m) => m[1]!));
const knobs = [...read('packages/plugins/terminal/src/aparte-terminal.ts').matchAll(/@cssprop\s+\[(--aparte-terminal-[\w-]+)(?:=var\((--aparte-[\w-]+)\))?\]/g)].map((m) => [m[1]!, m[2]] as const);
const NAMES = ['black', 'red', 'green', 'yellow', 'blue', 'magenta', 'cyan', 'white'];

describe('the stylesheet', () => {
    it('is what the plugin puts on the page', () => {
        expect(css.length).toBeGreaterThan(1500);
        expect(TERMINAL_STYLES).toBe(raw);
    });

    it("prefixes every class it styles with the plugin's family", () => {
        const classes = [...css.matchAll(/\.(-?[_a-zA-Z][\w-]*)/g)].map((m) => m[1]!);
        expect(classes.length).toBeGreaterThan(20);
        // The one thing of core's it places: where a detail sits in a tool's row.
        expect(classes.filter((c) => !/^aparte-(terminal|shell)-/.test(c) && c !== 'aparte-empty')).toEqual([]);
    });

    it("reads core's tokens, and its own ten only with core's behind them, as documented", () => {
        const names = [...css.matchAll(/var\((--aparte-[\w-]+)/g)].map((m) => m[1]!).filter((name) => !name.startsWith('--aparte-terminal-'));
        expect(names.length).toBeGreaterThan(25);
        expect(names.filter((name) => !declared.has(name))).toEqual([]);
        expect(knobs).toHaveLength(10);
        for (const [knob, fallback] of knobs) {
            if (fallback) for (const [, given] of css.matchAll(new RegExp(`var\\(${knob},\\s*var\\((--aparte-[\\w-]+)\\)`, 'g'))) expect(given, knob).toBe(fallback);
            // None without something behind it: read alone, it is nothing at all until an app sets it.
            expect(css, knob).toContain(`var(${knob}, `);
            expect(css, knob).not.toContain(`var(${knob})`);
        }
    });

    it('draws the eight colours, as an ink and as a ground, and the ink is what stands on a ground', () => {
        for (const name of NAMES) {
            expect(css, name).toMatch(new RegExp(`\\.aparte-terminal-${name}\\b`));
            expect(css, name).toMatch(new RegExp(`\\.aparte-terminal-on-${name}\\b`));
        }
    });

    it('uses logical properties, so a right-to-left page holds', () => {
        expect(css).not.toMatch(/(?:margin|padding|border)-(?:left|right)\b|(?:^|[;{\s])(?:left|right)\s*:|text-align\s*:\s*(?:left|right)/);
    });
});
