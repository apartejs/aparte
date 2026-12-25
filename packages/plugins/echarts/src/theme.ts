/**
 * The chat's look as an ECharts theme.
 *
 * A theme, not values merged into the option, because that is how ECharts layers a look:
 * it sits under every component of its kind (each axis, each legend, each series of a
 * type), and anything the option sets itself wins over it, by ECharts' own rule. And
 * `setTheme()` swaps it on a chart already drawn, so a light/dark switch recolours the
 * chart without drawing it again from nothing.
 */
import { SERIES_HUES, SERIES_HUES_DARK, seriesPalette } from '@aparte/core/drawing';
import { SAFE_FONT } from './option.js';

/** The chat's colours and font, resolved, as the theme is built from them. */
export interface EChartsTokens {
    /** Text: titles, legends, values (`--aparte-text`). */
    text: string;
    /** Quieter text: axis labels, subtitles (`--aparte-text-muted`). */
    muted: string;
    /** Lines: axes, grid, the tooltip's edge (`--aparte-border`). */
    border: string;
    /** The tooltip's ground (`--aparte-surface-1`). */
    surface: string;
    /** The page behind the chart (`--aparte-bg`): decides dark or light, and the gap between slices. */
    background: string;
    /** The first series' colour (`--aparte-primary`). */
    primary: string;
    /** A candlestick's rise (`--aparte-success`) and fall (`--aparte-error`). Left out, ECharts' own: a rise in red. */
    success?: string;
    error?: string;
    /** The chat's font (`--aparte-font-family`). Left out, ECharts' own. */
    fontFamily?: string;
    /** Dark or light; left out, read from `background`. */
    dark?: boolean;
    /** A title's size, in pixels (`--aparte-font-size-lg`). Left out, 18. */
    titleSize?: number;
}

/** The series colours after the primary, light and dark: core's, the same in every plugin that draws a chart. */
export const ECHARTS_SERIES_HUES = { light: SERIES_HUES, dark: SERIES_HUES_DARK } as const;

/** `#rgb`, `#rrggbb`, `rgb()` / `rgba()` as 0–255 channels; `null` for anything else. */
export function rgbOf(color: string): [number, number, number] | null {
    const c = color.trim();
    const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})(?:[0-9a-f]{2})?$/i.exec(c)?.[1];
    if (hex) {
        const full = hex.length === 3 ? hex.split('').map((h) => h + h).join('') : hex;
        return [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16)) as [number, number, number];
    }
    const fn = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)/i.exec(c);
    return fn ? [Number(fn[1]), Number(fn[2]), Number(fn[3])] : null;
}

/** sRGB → OKLab: the space where a distance is a difference a person sees. */
function oklab([r, g, b]: [number, number, number]): [number, number, number] {
    const lin = (v: number): number => { const s = v / 255; return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; };
    const [lr, lg, lb] = [lin(r), lin(g), lin(b)];
    const l = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb);
    const m = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb);
    const s = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb);
    return [
        0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
        1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
        0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
    ];
}

/** Whether a ground is dark: its OKLab lightness under 0.6. An unreadable colour reads light. */
export function isDark(color: string): boolean {
    const rgb = rgbOf(color);
    return rgb ? oklab(rgb)[0] < 0.6 : false;
}

/** The series colours: the chat's primary first, then the hues that stand apart from it (`seriesPalette`). */
export function echartsPalette(primary: string, dark = false): string[] {
    return seriesPalette(primary, dark);
}

/**
 * The ECharts theme the chat's tokens make: text, muted axis labels, grid and axis lines,
 * a transparent ground, the chat's font, the series palette, a tooltip on the chat's
 * surface. Hand it to `init` or `setTheme`; whatever the option sets itself wins over it.
 * Pure: the same tokens make the same theme, in Node as in a browser.
 */
export function echartsTheme(tokens: EChartsTokens): Record<string, unknown> {
    const { text, muted, border, surface, background } = tokens;
    const dark = tokens.dark ?? isDark(background);
    const font = tokens.fontFamily && SAFE_FONT.test(tokens.fontFamily) ? { fontFamily: tokens.fontFamily } : {};
    const axis = (splitLine: boolean) => ({
        axisLine: { lineStyle: { color: border } },
        axisTick: { lineStyle: { color: border } },
        axisLabel: { color: muted },
        nameTextStyle: { color: muted },
        splitLine: { show: splitLine, lineStyle: { color: border } },
        minorSplitLine: { lineStyle: { color: border } },
        splitArea: { areaStyle: { color: ['transparent', surface] } },
    });
    return {
        darkMode: dark,
        color: echartsPalette(tokens.primary, dark),
        backgroundColor: 'transparent',
        textStyle: { color: text, ...font },
        animationDuration: 480,
        animationEasing: 'quarticOut',
        title: { left: 0, padding: 0, textStyle: { color: text, fontSize: tokens.titleSize ?? 18, fontWeight: 'normal' }, subtextStyle: { color: muted } },
        legend: {
            left: 0,
            icon: 'circle',
            itemWidth: 8,
            itemHeight: 8,
            itemGap: 16,
            padding: 0,
            textStyle: { color: text },
            pageTextStyle: { color: muted },
            pageIconColor: text,
            pageIconInactiveColor: border,
            inactiveColor: border,
        },
        tooltip: {
            backgroundColor: surface, borderColor: border, borderWidth: 1, borderRadius: 8, textStyle: { color: text },
            extraCssText: 'box-shadow: var(--aparte-shadow-float);',
        },
        axisPointer: {
            lineStyle: { color: muted },
            crossStyle: { color: muted },
            label: { color: surface, backgroundColor: muted },
        },
        // A category axis draws no grid by default, in ECharts as here.
        categoryAxis: axis(false),
        valueAxis: axis(true),
        logAxis: axis(true),
        timeAxis: axis(true),
        radar: {
            axisName: { color: muted },
            axisLine: { lineStyle: { color: border } },
            splitLine: { lineStyle: { color: border } },
            splitArea: { areaStyle: { color: ['transparent', surface] } },
        },
        dataZoom: {
            borderColor: border,
            textStyle: { color: muted },
            handleStyle: { color: surface, borderColor: muted },
            moveHandleStyle: { color: muted },
            dataBackground: { lineStyle: { color: muted }, areaStyle: { color: border } },
        },
        visualMap: { textStyle: { color: text } },
        timeline: {
            lineStyle: { color: border },
            label: { color: muted },
            controlStyle: { color: muted, borderColor: muted },
        },
        toolbox: { iconStyle: { borderColor: muted } },
        calendar: {
            itemStyle: { color: 'transparent', borderColor: border },
            splitLine: { lineStyle: { color: muted } },
            dayLabel: { color: muted },
            monthLabel: { color: muted },
            yearLabel: { color: text },
        },
        gauge: { title: { color: muted }, detail: { color: text }, axisLabel: { color: muted } },
        line: { symbol: 'circle', symbolSize: 5, showSymbol: false, lineStyle: { width: 2 } },
        bar: { itemStyle: { borderRadius: 3 } },
        // The gap between two slices is the ground showing through; the words have no outline.
        pie: { itemStyle: { borderColor: background, borderWidth: 2 }, label: { color: text, textBorderWidth: 0 }, labelLine: { lineStyle: { color: muted } } },
        funnel: { itemStyle: { borderColor: background } },
        sunburst: { itemStyle: { borderColor: background } },
        // `color` is a day that closed above its open. ECharts' own is the Chinese market's: a rise in red.
        ...(tokens.success && tokens.error
            ? { candlestick: { itemStyle: { color: tokens.success, color0: tokens.error, borderColor: tokens.success, borderColor0: tokens.error } } }
            : {}),
        map: { label: { color: text }, itemStyle: { areaColor: surface, borderColor: border } },
        geo: { label: { color: text }, itemStyle: { areaColor: surface, borderColor: border } },
    };
}

/** The tokens a chart reads, with the colour each falls back to. */
const TOKENS = {
    text: ['--aparte-text', '#1a1a1a'],
    muted: ['--aparte-text-muted', '#666666'],
    border: ['--aparte-border', '#d0d0d0'],
    surface: ['--aparte-surface-1', '#fafafa'],
    background: ['--aparte-bg', '#ffffff'],
    primary: ['--aparte-primary', '#3b5bdb'],
    success: ['--aparte-success', '#1a7f37'],
    error: ['--aparte-error', '#cf222e'],
} as const;

/**
 * The tokens as they apply at `el`, each resolved by the browser. A token may be
 * `color-mix()` or `oklch()`, which ECharts' colour parser cannot read (it derives hover and
 * label colours from them), so each is painted on a one-pixel canvas and read back as
 * `rgb()` — whatever the browser's own serialisation of it.
 */
export function readTokens(el: HTMLElement): EChartsTokens {
    const style = getComputedStyle(el);
    const probe = document.createElement('span');
    probe.style.display = 'none';
    el.appendChild(probe);
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 1;
    const paint = canvas.getContext?.('2d', { willReadFrequently: true }) ?? null;
    const read = (token: string, fallback: string): string => {
        probe.style.color = `var(${token}, ${fallback})`;
        const computed = getComputedStyle(probe).color || fallback;
        if (!paint) return computed;
        paint.clearRect(0, 0, 1, 1);
        paint.fillStyle = '#000';
        paint.fillStyle = computed;
        paint.fillRect(0, 0, 1, 1);
        const [r, g, b, a] = paint.getImageData(0, 0, 1, 1).data;
        return a === 255 ? `rgb(${r}, ${g}, ${b})` : `rgba(${r}, ${g}, ${b}, ${((a ?? 0) / 255).toFixed(3)})`;
    };
    try {
        const tokens = Object.fromEntries(
            Object.entries(TOKENS).map(([name, [token, fallback]]) => [name, read(token, fallback)]),
        ) as unknown as EChartsTokens;
        probe.style.fontSize = 'var(--aparte-font-size-lg, 18px)';
        const titleSize = parseFloat(getComputedStyle(probe).fontSize);
        if (titleSize > 0) tokens.titleSize = titleSize;
        const font = style.getPropertyValue('--aparte-font-family').trim() || style.fontFamily;
        if (font) tokens.fontFamily = font;
        return tokens;
    } finally {
        probe.remove();
    }
}
