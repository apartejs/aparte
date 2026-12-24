/**
 * `@aparte/core/drawing`: the colours of the series of a chart, one list for every renderer.
 *
 * Each plugin had its own: ECharts started from the hue nearest the brand, Chart.js from the
 * first one far from it, and Mermaid had neither, so the same figures changed colour from one
 * drawing to the next. The measures are made again here, apart from the code that uses them.
 */
import { describe, expect, it, vi } from 'vitest';
import { SERIES_HUES, SERIES_HUES_DARK, flat, seriesPalette } from '../drawing.js';

const DAY = { brand: '#7a4d08', grounds: ['#f3f1f8', '#fbfafd'] }, NIGHT = { brand: '#e4b160', grounds: ['#15111c', '#201a2a'] };
const BRANDS = [DAY.brand, NIGHT.brand, '#3b5bdb', '#dc2626', '#16a34a', '#7c3aed', '#0d9488', '#ea580c', '#000000', '#808080'];

const linear = (hex: string): number[] => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
const light = (hex: string): number => linear(hex).reduce((sum, c, i) => sum + c * [0.2126, 0.7152, 0.0722][i]!, 0);
const contrast = (a: string, b: string): number => (Math.max(light(a), light(b)) + 0.05) / (Math.min(light(a), light(b)) + 0.05);
const lab = (hex: string): number[] => {
    const [r, g, b] = linear(hex);
    const l = Math.cbrt(0.4122214708 * r! + 0.5363325363 * g! + 0.0514459929 * b!), m = Math.cbrt(0.2119034982 * r! + 0.6806995451 * g! + 0.1073969566 * b!), s = Math.cbrt(0.0883024619 * r! + 0.2817188376 * g! + 0.6299787005 * b!);
    return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
};
const apart = (a: string, b: string): number => 100 * Math.hypot(...lab(a).map((v, i) => v - lab(b)[i]!));

describe('the colours of the series', () => {
    it('are two flat lists of eight, the same hues for a light ground and for a dark one', () => {
        for (const list of [SERIES_HUES, SERIES_HUES_DARK]) {
            expect(list).toHaveLength(8);
            for (const hue of list) expect(hue).toMatch(/^#[0-9a-f]{6}$/);
        }
    });

    it.each([['day', SERIES_HUES, DAY.grounds], ['night', SERIES_HUES_DARK, NIGHT.grounds]] as const)('read at 3 to 1 on the page and on the paper, by %s', (_name, hues, grounds) => {
        for (const hue of hues) for (const ground of grounds) expect(contrast(hue, ground), `${hue} on ${ground}`).toBeGreaterThanOrEqual(3);
    });

    it('start with the brand, then hold no colour used twice', () => {
        for (const brand of BRANDS) for (const dark of [false, true]) {
            const palette = seriesPalette(brand, dark);
            expect(palette[0]).toBe(brand);
            expect(palette.length, brand).toBeGreaterThanOrEqual(6);
            expect(palette.length, brand).toBeLessThanOrEqual(8);
            expect(new Set(palette).size).toBe(palette.length);
            for (const hue of palette.slice(1)) expect(dark ? SERIES_HUES_DARK : SERIES_HUES).toContain(hue);
        }
    });

    it('keep their place when the page turns dark, so a series keeps its hue', () => {
        const place = (brand: string, dark: boolean): number[] => seriesPalette(brand, dark).slice(1).map((hue) => (dark ? SERIES_HUES_DARK : SERIES_HUES as readonly string[]).indexOf(hue as never));
        expect(place(DAY.brand, false)).toEqual(place(NIGHT.brand, true));
        expect(place(DAY.brand, false).length).toBeGreaterThanOrEqual(5);
    });

    it('hold nothing that could be taken for the brand', () => {
        // The brass of the default look: its orange and its yellow are left out.
        for (const [palette, hues] of [[seriesPalette(DAY.brand), SERIES_HUES], [seriesPalette(NIGHT.brand, true), SERIES_HUES_DARK]] as const) {
            expect(palette).not.toContain(hues[1]);
            expect(palette).not.toContain(hues[7]);
        }
    });

    it('put side by side two that can be told apart', () => {
        for (const [brand, dark] of [[DAY.brand, false], [NIGHT.brand, true]] as const) {
            const palette = seriesPalette(brand, dark);
            for (let i = 1; i < palette.length; i++) expect(apart(palette[i]!, palette[i - 1]!), `${palette[i - 1]} then ${palette[i]}`).toBeGreaterThanOrEqual(12);
        }
    });

    it('keep first a brand that cannot be read, before the fixed hues', () => {
        expect(seriesPalette('oklch(0.6 0.1 30)')[0]).toBe('oklch(0.6 0.1 30)');
        expect(seriesPalette('oklch(0.6 0.1 30)')).toHaveLength(8);
    });

    it('are the same list for the same brand', () => {
        expect(seriesPalette('#123456')).toBe(seriesPalette('#123456'));
        expect(seriesPalette('#123456', true)).not.toBe(seriesPalette('#123456'));
    });
});

describe('`flat`: a see-through colour, painted on its ground', () => {
    it.each([
        ['rgb(0 0 0 / 0.5)', '#ffffff', '#808080'],
        ['rgba(0, 0, 0, 50%)', '#ffffff', '#808080'],
        ['#00000080', '#ffffff', '#7f7f7f'],
        ['color(srgb 1 0 0 / 0.5)', '#000000', '#800000'],
        ['#abc', '#000000', '#aabbcc'],
        ['rgb(31 26 43 / 0.11)', 'rgb(243, 241, 248)', '#dcd9e1'],
    ])('%s on %s is %s', (color, ground, painted) => {
        expect(flat(color, ground)).toBe(painted);
    });

    it('asks the browser for a colour it cannot read, and gives the colour back where there is none to ask', () => {
        const fills: string[] = [];
        const paint = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
            set fillStyle(v: string) { fills.push(v); }, get fillStyle() { return ''; }, fillRect: () => {}, getImageData: () => ({ data: [1, 2, 3, 255] }),
        } as unknown as CanvasRenderingContext2D);
        expect(flat('oklch(0.7 0.1 80)', '#ffffff')).toBe('#010203');
        expect(fills).toEqual(['#ffffff', 'oklch(0.7 0.1 80)']);
        paint.mockReturnValue(null);
        expect(flat('oklch(0.7 0.1 80)', '#ffffff')).toBe('oklch(0.7 0.1 80)');
        paint.mockRestore();
    });
});
