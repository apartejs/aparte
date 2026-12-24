/**
 * The chat's look as an ECharts theme: built from tokens alone, so checked in Node; and
 * the tokens as the browser resolves them, stood in for where jsdom cannot.
 */
import { describe, it, expect, afterEach, vi } from 'vitest';
import { SERIES_HUES, SERIES_HUES_DARK, seriesPalette } from '@aparte/core/drawing';
import { ECHARTS_SERIES_HUES, echartsPalette, echartsTheme, isDark, readTokens, rgbOf, type EChartsTokens } from './theme.js';

const LIGHT: EChartsTokens = {
    text: '#241f2b', muted: '#6d6479', border: '#e5ddce', surface: '#fffdf8', background: '#f6f2ea', primary: '#b07d33',
    fontFamily: 'system-ui, -apple-system, sans-serif',
};
const DARK: EChartsTokens = { ...LIGHT, text: '#f2eee7', muted: '#a89bb6', border: '#342a40', surface: '#211b28', background: '#17141c', primary: '#d9a24b' };

afterEach(() => { vi.restoreAllMocks(); document.body.innerHTML = ''; });

describe('rgbOf', () => {
    it('reads hex and rgb() / rgba() in both syntaxes', () => {
        expect(rgbOf('#abc')).toEqual([170, 187, 204]);
        expect(rgbOf('#b07d33')).toEqual([176, 125, 51]);
        expect(rgbOf('#b07d33ff')).toEqual([176, 125, 51]);
        expect(rgbOf('rgb(1, 2, 3)')).toEqual([1, 2, 3]);
        expect(rgbOf('rgba(1 2 3 / 50%)')).toEqual([1, 2, 3]);
        expect(rgbOf('oklch(0.7 0.1 80)')).toBeNull();
    });
});

describe('isDark', () => {
    it('tells a dark ground from a light one, and reads an unknown one as light', () => {
        expect(isDark('#17141c')).toBe(true);
        expect(isDark('#f6f2ea')).toBe(false);
        expect(isDark('transparent')).toBe(false);
    });
});

describe('echartsPalette', () => {
    it('is core\'s, in the same order as Chart.js: a series keeps its colour from one to the other', () => {
        for (const primary of ['#7a4d08', '#e4b160', '#2a78d6', 'oklch(0.7 0.1 80)']) {
            for (const dark of [false, true]) expect(echartsPalette(primary, dark)).toBe(seriesPalette(primary, dark));
        }
        expect(ECHARTS_SERIES_HUES).toEqual({ light: SERIES_HUES, dark: SERIES_HUES_DARK });
    });
});

describe('echartsTheme', () => {
    it('makes the chat\'s look an ECharts theme', () => {
        const theme = echartsTheme(LIGHT) as Record<string, any>;
        expect(theme['darkMode']).toBe(false);
        expect(theme['backgroundColor']).toBe('transparent');
        expect(theme['color'][0]).toBe('#b07d33');
        expect(theme['textStyle']).toEqual({ color: '#241f2b', fontFamily: 'system-ui, -apple-system, sans-serif' });
        expect(theme['title'].subtextStyle.color).toBe('#6d6479');
        expect(theme['tooltip']).toMatchObject({ backgroundColor: '#fffdf8', borderColor: '#e5ddce', textStyle: { color: '#241f2b' } });
        expect(theme['valueAxis'].axisLabel.color).toBe('#6d6479');
        expect(theme['valueAxis'].splitLine).toEqual({ show: true, lineStyle: { color: '#e5ddce' } });
        expect(theme['categoryAxis'].splitLine.show).toBe(false);
        expect(theme['legend'].textStyle.color).toBe('#241f2b');
        expect(theme['pie'].itemStyle.borderColor).toBe('#f6f2ea');
        expect(theme['pie'].label, 'the names of the slices, in the ink of the text, with no outline').toEqual({ color: '#241f2b', textBorderWidth: 0 });
        expect([theme['animationDuration'], theme['animationEasing']]).toEqual([480, 'quarticOut']);
    });

    it('draws a rise in the success colour and a fall in the error one', () => {
        // ECharts' own candlestick is the Chinese market's: a rise is red, a fall green.
        const theme = echartsTheme({ ...LIGHT, success: '#0b6b3a', error: '#b3261e' }) as Record<string, any>;
        // `color` is the body of a day that closed above its open, `color0` of one below.
        expect(theme['candlestick'].itemStyle).toEqual({ color: '#0b6b3a', color0: '#b3261e', borderColor: '#0b6b3a', borderColor0: '#b3261e' });
    });

    it('leaves a candlestick to ECharts when the tokens carry no success and error', () => {
        expect((echartsTheme(LIGHT) as Record<string, any>)['candlestick']).toBeUndefined();
    });

    it('reads dark from the ground, unless told', () => {
        const dark = echartsTheme(DARK) as Record<string, any>;
        expect(dark['darkMode']).toBe(true);
        expect(dark['color']).toBe(echartsPalette(DARK.primary, true));
        expect((echartsTheme({ ...DARK, dark: false }) as Record<string, any>)['darkMode']).toBe(false);
    });

    it('leaves the font to ECharts when the token is not a plain font name', () => {
        expect((echartsTheme({ ...LIGHT, fontFamily: 'x; fill: url(a)' }) as Record<string, any>)['textStyle']).toEqual({ color: '#241f2b' });
        expect((echartsTheme({ ...LIGHT, fontFamily: undefined }) as Record<string, any>)['textStyle']).toEqual({ color: '#241f2b' });
    });
});

describe('readTokens', () => {
    it('resolves each token through the browser and a one-pixel canvas', () => {
        // jsdom takes no `var()`: stand in for the browser's computed colour, and for the
        // canvas that turns any colour it understands into pixels.
        let painted = '';
        const paint = {
            clearRect: () => {},
            fillRect: () => {},
            set fillStyle(v: string) { painted = v; },
            get fillStyle() { return painted; },
            getImageData: () => ({ data: painted === 'rgb(9, 9, 9)' ? [9, 9, 9, 128] : [200, 100, 50, 255] }),
        };
        vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(paint as unknown as CanvasRenderingContext2D);
        const real = window.getComputedStyle.bind(window);
        // The chat's style is read first, then the probe once per token: the border is the third.
        let reads = 0;
        vi.spyOn(window, 'getComputedStyle').mockImplementation((el) => {
            const style = real(el);
            const read = reads++;
            return new Proxy(style, {
                get(target, key) {
                    if (key === 'color') return read === 3 ? 'rgb(9, 9, 9)' : 'oklch(0.7 0.1 80)';
                    if (key === 'getPropertyValue') return (name: string) => (name === '--aparte-font-family' ? ' Inter, sans-serif ' : '');
                    const v = Reflect.get(target, key);
                    return typeof v === 'function' ? v.bind(target) : v;
                },
            });
        });
        const el = document.createElement('div');
        document.body.appendChild(el);
        const tokens = readTokens(el);
        expect(tokens.text).toBe('rgb(200, 100, 50)');
        expect(tokens.border).toBe('rgba(9, 9, 9, 0.502)');
        expect(tokens.fontFamily).toBe('Inter, sans-serif');
        // The probe was taken away again.
        expect(el.childNodes).toHaveLength(0);
    });

    it('keeps the computed colours where there is no canvas, and the fallbacks where there is nothing', () => {
        vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
        vi.spyOn(window, 'getComputedStyle').mockImplementation(() => ({ color: '', fontFamily: '', getPropertyValue: () => '' }) as unknown as CSSStyleDeclaration);
        const el = document.createElement('div');
        const tokens = readTokens(el);
        expect(tokens).toEqual({ text: '#1a1a1a', muted: '#666666', border: '#d0d0d0', surface: '#fafafa', background: '#ffffff', primary: '#3b5bdb', success: '#1a7f37', error: '#cf222e' });
    });
});
