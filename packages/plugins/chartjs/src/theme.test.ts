/**
 * The chat's look as a Chart.js config — a pure function, checked in Node terms — and the
 * series palette it colours datasets from.
 */
import { describe, it, expect, afterEach, vi } from 'vitest';
import { themeChartjsConfig, readTokens, type ChartjsTokens } from './theme.js';
import * as drawing from '@aparte/core/drawing';
import { SERIES_HUES, inkOn, parseColor, seriesPalette, withAlpha } from './palette.js';
import type { ChartjsConfig } from './source.js';

const tokens: ChartjsTokens = {
    text: '#111111', muted: '#666666', border: '#dddddd', surface: '#fafafa',
    background: '#ffffff', primary: '#3b5bdb', fontFamily: 'Inter, sans-serif',
};

const config = (type: string, datasets: Array<Record<string, unknown>> = [{ data: [1, 2] }], options?: Record<string, unknown>): ChartjsConfig =>
    ({ type, data: { labels: ['a', 'b'], datasets }, ...(options ? { options } : {}) });

afterEach(() => {
    vi.restoreAllMocks();
});

describe('themeChartjsConfig', () => {
    it('gives text, lines, the tooltip and the font the chat\'s tokens', () => {
        const o = themeChartjsConfig(config('bar'), tokens).options as Record<string, any>;
        expect(o['color']).toBe('#111111');
        expect(o['borderColor']).toBe('#dddddd');
        expect(o['font']).toEqual({ family: 'Inter, sans-serif' });
        expect(o['plugins'].legend.labels.color).toBe('#111111');
        expect(o['plugins'].title.color).toBe('#111111');
        expect(o['plugins'].subtitle.color).toBe('#666666');
        expect(o['plugins'].tooltip).toMatchObject({ backgroundColor: '#fafafa', titleColor: '#111111', bodyColor: '#111111', borderColor: '#dddddd', borderWidth: 1 });
        expect(o['scales'].x.grid.color).toBe('#dddddd');
        expect(o['scales'].y.ticks.color).toBe('#666666');
        expect(o['scales'].y.border.color).toBe('#dddddd');
        expect(o['scales'].x.title.color).toBe('#666666');
    });

    it('hands every text its font, which Chart.js does not pass down from `options.font`', () => {
        // Chart.js resolves a legend's font against its own defaults, not the config's
        // `options.font`: the canvas drew every word in Helvetica, whatever the chat's font.
        const family = { family: 'Inter, sans-serif' };
        const o = themeChartjsConfig(config('bar'), tokens).options as Record<string, any>;
        expect(o['plugins'].legend.labels.font).toEqual(family);
        expect(o['plugins'].title.font, 'a title is the chat\'s large size, not bold').toEqual({ ...family, size: 18, weight: 'normal' });
        expect(o['plugins'].subtitle.font).toEqual(family);
        expect(o['plugins'].tooltip.titleFont).toEqual(family);
        expect(o['plugins'].tooltip.bodyFont).toEqual(family);
        expect(o['plugins'].tooltip.footerFont).toEqual(family);
        expect(o['scales'].x.ticks.font).toEqual(family);
        expect(o['scales'].y.title.font).toEqual(family);
        const radar = themeChartjsConfig(config('radar'), tokens).options as Record<string, any>;
        expect(radar['scales'].r.pointLabels.font).toEqual(family);
    });

    it('fills in only the family of a font the config sets in part', () => {
        const own = config('bar', [{ data: [1] }], { font: { family: 'Georgia' }, plugins: { title: { font: { size: 20 } } }, scales: { x: { ticks: { font: { family: 'Courier' } } } } });
        const o = themeChartjsConfig(own, tokens).options as Record<string, any>;
        // The config's own `options.font` is its font for the whole chart.
        expect(o['plugins'].title.font).toEqual({ size: 20, family: 'Georgia', weight: 'normal' });
        expect(o['scales'].x.ticks.font).toEqual({ family: 'Courier' });
        expect(o['scales'].y.ticks.font).toEqual({ family: 'Georgia' });
    });

    it('keeps every value the config sets itself', () => {
        const own = config('line', [{ data: [1], borderColor: 'red' }], {
            color: 'navy',
            font: { family: 'Georgia', size: 14 },
            plugins: { legend: { labels: { color: 'green' } }, tooltip: { backgroundColor: 'black' } },
            scales: { y: { grid: { color: 'pink' }, ticks: { color: 'teal' } } },
        });
        const o = themeChartjsConfig(own, tokens).options as Record<string, any>;
        expect(o['color']).toBe('navy');
        expect(o['font']).toEqual({ family: 'Georgia', size: 14 });
        expect(o['plugins'].legend.labels.color).toBe('green');
        expect(o['plugins'].tooltip.backgroundColor).toBe('black');
        expect(o['plugins'].tooltip.bodyColor).toBe('#111111');
        expect(o['scales'].y.grid.color).toBe('pink');
        expect(o['scales'].y.ticks.color).toBe('teal');
        // The x axis it did not name is still themed.
        expect(o['scales'].x.grid.color).toBe('#dddddd');
        const dataset = themeChartjsConfig(own, tokens).data.datasets[0]!;
        expect(dataset['borderColor']).toBe('red');
        expect(dataset['backgroundColor']).toBeUndefined();
    });

    it('leaves a value it cannot merge into as it is', () => {
        const o = themeChartjsConfig(config('bar', undefined, { plugins: { legend: false, tooltip: 'off' }, scales: { x: 'auto' } }), tokens).options as Record<string, any>;
        expect(o['plugins'].legend).toBe(false);
        expect(o['plugins'].tooltip).toBe('off');
        expect(o['scales'].x).toBe('auto');
    });

    it('returns a new config and leaves the one it was given untouched', () => {
        const input = config('bar');
        const before = JSON.stringify(input);
        const out = themeChartjsConfig(input, tokens);
        expect(JSON.stringify(input)).toBe(before);
        expect(out.data.datasets[0]).not.toBe(input.data.datasets[0]);
    });

    it('draws no axis on a pie, and a radial one on a radar or a polar area', () => {
        expect(themeChartjsConfig(config('pie'), tokens).options!['scales']).toBeUndefined();
        expect(themeChartjsConfig(config('doughnut'), tokens).options!['scales']).toBeUndefined();
        for (const type of ['radar', 'polarArea']) {
            const r = (themeChartjsConfig(config(type), tokens).options!['scales'] as Record<string, any>)['r'];
            expect(r.angleLines.color).toBe('#dddddd');
            expect(r.pointLabels.color).toBe('#111111');
            expect(r.ticks.backdropColor).toBe('#ffffff');
        }
        const named = themeChartjsConfig(config('bar', undefined, { scales: { speed: { type: 'radialLinear' } } }), tokens).options!['scales'] as Record<string, any>;
        expect(named['speed'].pointLabels.color).toBe('#111111');
    });

    it('colours each dataset by its series, the primary first', () => {
        const out = themeChartjsConfig(config('bar', [{ data: [1] }, { data: [2] }]), tokens).data.datasets;
        const palette = seriesPalette('#3b5bdb');
        expect(out[0]!['borderColor']).toBe('#3b5bdb');
        expect(out[0]!['backgroundColor'], 'a bar is solid').toBe('#3b5bdb');
        expect(out[0]).toMatchObject({ borderWidth: 0, borderRadius: 3 });
        expect(out[1]!['borderColor']).toBe(palette[1]);
    });

    it('draws a line solid with a translucent area, and a mixed chart by each dataset\'s own type', () => {
        const out = themeChartjsConfig(config('bar', [{ data: [1] }, { type: 'line', data: [2] }]), tokens).data.datasets;
        expect(out[1]).toMatchObject({ borderColor: seriesPalette('#3b5bdb')[1], pointBackgroundColor: seriesPalette('#3b5bdb')[1], borderWidth: 2 });
        expect(String(out[1]!['backgroundColor'])).toMatch(/^rgba\(.*, 0\.2\)$/);
        const scatter = themeChartjsConfig(config('scatter'), tokens).data.datasets[0]!;
        expect(scatter['backgroundColor']).toBe('rgba(59, 91, 219, 0.6)');
    });

    it('gives a pie a colour per slice, with the page between them', () => {
        const pie = themeChartjsConfig(config('pie', [{ data: [1, 2, 3] }]), tokens).data.datasets[0]!;
        expect(pie['backgroundColor']).toEqual(seriesPalette('#3b5bdb').slice(0, 3).map((c) => withAlpha(c, 1)));
        expect(pie['borderColor']).toBe('#ffffff');
        expect(pie['borderWidth']).toBe(2);
        const polar = themeChartjsConfig(config('polarArea', [{ data: [1] }]), tokens).data.datasets[0]!;
        expect(polar['backgroundColor']).toEqual(['rgba(59, 91, 219, 0.7)']);
    });

    it('draws a series past the last hue in the muted colour, never a recycled hue', () => {
        const many = Array.from({ length: 10 }, () => ({ data: [1] }));
        const out = themeChartjsConfig(config('line', many), tokens).data.datasets;
        const palette = seriesPalette('#3b5bdb');
        expect(out[palette.length]!['borderColor']).toBe('#666666');
        expect(out[9]!['borderColor']).toBe('#666666');
        expect(new Set(out.slice(0, palette.length).map((d) => d['borderColor'])).size).toBe(palette.length);
    });
});

describe('the series', () => {
    it('are core\'s, the same list for every plugin that draws a chart, and a plain one', () => {
        expect(SERIES_HUES).toHaveLength(8);
        for (const hue of SERIES_HUES) expect(hue).toMatch(/^#[0-9a-f]{6}$/);
        expect(seriesPalette).toBe(drawing.seriesPalette);
    });

    it('take the hues made for the page they are on', () => {
        const first = (background: string): unknown => themeChartjsConfig(config('bar', [{ data: [1] }, { data: [2] }]), { ...tokens, background }).data.datasets[1]!['backgroundColor'];
        expect(first('#ffffff')).toBe(drawing.seriesPalette('#3b5bdb')[1]);
        expect(first('#15111c')).toBe(drawing.seriesPalette('#3b5bdb', true)[1]);
        expect(first('#15111c')).not.toBe(first('#ffffff'));
    });
});

describe('what is read across', () => {
    const grids = (type: string, options?: Record<string, unknown>): unknown[] => {
        const { x, y } = themeChartjsConfig(config(type, undefined, options), tokens).options!['scales'] as Record<string, any>;
        return [x.grid.display, y.grid.display];
    };
    it('has its lines: the values, on whichever axis, and both on a scatter', () => {
        expect(grids('bar')).toEqual([false, undefined]);
        expect(grids('bar', { indexAxis: 'y' })).toEqual([undefined, false]);
        expect(grids('scatter')).toEqual([undefined, undefined]);
        expect(grids('bar', { scales: { x: { grid: { display: true } } } })).toEqual([true, undefined]);
    });
});

describe('the entrance', () => {
    const motion = (animation?: unknown): unknown => (themeChartjsConfig(config('bar', undefined, animation === undefined ? undefined : { animation }), tokens).options as Record<string, unknown>)['animation'];
    it('is short, and the one the config sets wins', () => {
        expect(motion()).toEqual({ duration: 480, easing: 'easeOutQuart' });
        expect(motion({ duration: 2000 })).toEqual({ duration: 2000, easing: 'easeOutQuart' });
        expect(motion(false)).toBe(false);
    });
});

describe('colours', () => {
    it('reads #rgb, #rrggbb and rgb(), and adds an alpha only to what it read', () => {
        expect(parseColor('#abc')).toEqual([170, 187, 204]);
        expect(parseColor('rgba(1, 2, 3, 0.5)')).toEqual([1, 2, 3]);
        expect(parseColor('red')).toBeNull();
        expect(withAlpha('#000000', 0.5)).toBe('rgba(0, 0, 0, 0.5)');
        expect(withAlpha('color-mix(in srgb, red, blue)', 0.5)).toBe('color-mix(in srgb, red, blue)');
    });

    it('gives the ink that reads on a slice', () => {
        expect(inkOn('#674fbd')).toBe('#ffffff');
        expect(inkOn('#e4b160')).toBe('#15111c');
    });
});

describe('readTokens', () => {
    it('resolves each token through the browser, flat on the page, beside the chart and not in it', () => {
        const probe = { color: '', fontFamily: 'Inter', fontSize: '20px' };
        vi.spyOn(window, 'getComputedStyle').mockImplementation((el) => {
            const asked = (el as HTMLElement).style.color;
            return { ...probe, color: asked.includes('--aparte-border') ? 'rgb(0 0 0 / 0.5)' : asked.includes('--aparte-bg') ? 'rgb(255, 255, 255)' : 'color(srgb 1 0 0)' } as CSSStyleDeclaration;
        });
        const host = document.createElement('div');
        document.body.appendChild(host);
        const t = readTokens(host);
        // Read by the probe's own style, which jsdom keeps only when it parses it.
        expect(Object.values(t).slice(0, 6).every((colour) => /^#[0-9a-f]{6}$/.test(String(colour)))).toBe(true);
        expect(t).toMatchObject({ fontFamily: 'Inter', titleSize: 20 });
        expect(host.childNodes).toHaveLength(0);
        host.remove();
    });

    it('takes a fallback font', () => {
        vi.spyOn(window, 'getComputedStyle').mockImplementation(() => ({ color: 'rgb(9, 9, 9)', fontFamily: '' }) as CSSStyleDeclaration);
        const t = readTokens(document.createElement('div'));
        expect(t.text).toBe('#090909');
        expect(t.fontFamily).toBe('system-ui, sans-serif');
        expect(t.titleSize).toBeUndefined();
    });

    it('falls back to its defaults when a token cannot be computed', () => {
        vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
        vi.spyOn(window, 'getComputedStyle').mockImplementation(() => ({ color: '', fontFamily: 'X' }) as CSSStyleDeclaration);
        expect(readTokens(document.createElement('div')).primary).toBe('#3b5bdb');
    });

    it('has its defaults with no getComputedStyle at all', () => {
        vi.stubGlobal('getComputedStyle', undefined);
        try {
            expect(readTokens(document.createElement('div'))).toMatchObject({ text: '#1a1a1a', fontFamily: 'system-ui, sans-serif' });
        } finally {
            vi.unstubAllGlobals();
        }
    });
});
