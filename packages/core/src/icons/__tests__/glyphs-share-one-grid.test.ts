/**
 * The built-in glyphs share one grid and one stroke (UI audit, visual half — LOT 17).
 *
 * Two of the 28 were drawn on a 16-unit grid (`download`, `stop`) among siblings on 24,
 * so the same `stroke-width="2"` painted 50 % heavier on them — visible in a row of
 * buttons. And two glyphs the documented shell markup needs — the hamburger (`menu`) and
 * the alert's triangle — lived only in the extended set, behind `@aparte/core/icons`, so
 * `<aparte-icon name="menu">` in core's own app-header example drew a 16px hole. The
 * rule from the house doc: `glyphs.ts` is the set core draws; core's documented markup
 * is core's drawing.
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, it, expect } from 'vitest';
import { APARTE_ICON_GLYPHS } from '../glyphs.js';
import { APARTE_EXTENDED_ICON_GLYPHS, panelLeftIcon, panelRightIcon } from '../extended.js';

const entries = Object.entries(APARTE_ICON_GLYPHS) as Array<[string, string]>;

describe('the built-in glyph set', () => {
    it('is the set core draws — and that includes what its documented shell markup asks for', () => {
        expect(Object.keys(APARTE_ICON_GLYPHS)).toEqual(expect.arrayContaining(['menu', 'alertTriangle']));
        expect(Object.keys(APARTE_EXTENDED_ICON_GLYPHS)).not.toContain('menu');
        expect(Object.keys(APARTE_EXTENDED_ICON_GLYPHS)).not.toContain('alertTriangle');
    });

    it.each(entries)('%s is drawn on the 24-unit grid', (_name, svg) => {
        expect(svg).toContain('viewBox="0 0 24 24"');
    });

    it.each(entries.filter(([, svg]) => /stroke="currentColor"/.test(svg)))('%s strokes at 2 units', (_name, svg) => {
        expect(svg).toContain('stroke-width="2"');
    });

    it('draws every ring with a radius of 9', () => {
        // A gear's ring is inside its teeth.
        const rings = [...entries, ...Object.entries(APARTE_EXTENDED_ICON_GLYPHS)].flatMap(([name, svg]) => [...svg.matchAll(/<circle cx="12" cy="12" r="([\d.]+)"/g)].filter((m) => name !== 'settings' && Number(m[1]) > 5).map((m) => `${name} ${m[1]}`));
        expect(rings.length).toBeGreaterThan(3);
        expect(rings.filter((ring) => !ring.endsWith(' 9'))).toEqual([]);
    });

    it.each(entries)('%s carries no size of its own', (_name, svg) => {
        // The <svg> opening tag only — a <rect> inside legitimately has a width.
        const open = svg.match(/^<svg[^>]*>/)?.[0] ?? '';
        expect(open).not.toMatch(/\swidth=/);
        expect(open).not.toMatch(/\sheight=/);
    });
});

describe('the panel glyphs of the extended set', () => {
    it('draws the end-side panel as the mirror of the start-side one: same frame, divider at 24 − 9', () => {
        expect(APARTE_EXTENDED_ICON_GLYPHS).toHaveProperty('panelRight', panelRightIcon);
        expect(panelLeftIcon).toContain('<path d="M9 3v18"/>');
        expect(panelRightIcon).toBe(panelLeftIcon.replace('<path d="M9 3v18"/>', '<path d="M15 3v18"/>'));
    });
});

/** What draws glyphs outside core: the cards, and the marks of the vendors in the model list. */
describe('the glyphs of the packages around core', () => {
    // Up from where the suite runs, the package or the root: under Vite `import.meta.url` is no file.
    const packages = [resolve(process.cwd(), 'packages'), resolve(process.cwd(), '..')].find((at) => existsSync(resolve(at, 'plugins/cards')))!;
    const cards = resolve(packages, 'plugins/cards/src');
    const files = [
        ...readdirSync(cards, { withFileTypes: true }).filter((entry) => entry.isDirectory()).flatMap(({ name }) => readdirSync(resolve(cards, name)).filter((file) => /^(icons|glyphs)\.ts$/.test(file)).map((file) => `plugins/cards/src/${name}/${file}`)),
        'providers/ai/openai-compat/src/vendors.ts',
    ];
    const source = (file: string): string => readFileSync(resolve(packages, file), 'utf8');

    it('are where this looks for them', () => {
        expect(files.length).toBeGreaterThan(11);
        expect(files.reduce((count, file) => count + (source(file).match(/\bsvg\(|\bsolid\(|<svg/g)?.length ?? 0), 0)).toBeGreaterThan(60);
    });

    it.each(files)('%s: on the 24-unit grid, at 2 units, with no size of its own', (file) => {
        for (const open of source(file).match(/<svg[^>]*>/g) ?? []) {
            // Two drawings are pictures, not glyphs: the sky of the weather, the seal of an order.
            if (/viewBox="0 0 64 64"/.test(open)) { expect(file).toMatch(/(weather|order)\/icons\.ts$/); continue; }
            expect(open).toContain('viewBox="0 0 24 24"');
            if (/stroke="currentColor"/.test(open)) expect(open).toContain('stroke-width="2"');
            expect(open).not.toMatch(/\s(width|height)=/);
        }
    });
});
