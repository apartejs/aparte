/**
 * The chat's look, as a Chart.js config: the colours and the font a chart takes from the
 * chat's tokens wherever its config does not set its own.
 */
import type { ChartjsConfig } from './source.js';
import { flat } from '@aparte/core/drawing';
import { darkGround, seriesPalette, withAlpha } from './palette.js';

/** The chat's tokens a chart is drawn in, as colours a canvas reads. */
export interface ChartjsTokens {
    /** Text: titles, legends, point labels (`--aparte-text`). */
    text: string;
    /** Quieter text: axis ticks and titles, subtitles (`--aparte-text-muted`). */
    muted: string;
    /** Grid and axis lines, the tooltip's border (`--aparte-border`). */
    border: string;
    /** The tooltip's ground (`--aparte-surface-1`). */
    surface: string;
    /** The page behind the chart: the gap between slices, a radial tick's backdrop (`--aparte-bg`). */
    background: string;
    /** The first series (`--aparte-primary`); the others follow it, see `seriesPalette`. */
    primary: string;
    /** The chat's font (`--aparte-font-family`). */
    fontFamily: string;
    /** A title's size, in pixels (`--aparte-font-size-lg`). Left out, 18. */
    titleSize?: number;
}

type Obj = Record<string, unknown>;

/** `parent[key]` as an object, made one if it is not set; `null` if it is set to anything else. */
function child(parent: Obj, key: string): Obj | null {
    const value = parent[key];
    if (value === undefined) return (parent[key] = {}) as Obj;
    return typeof value === 'object' && value !== null && !Array.isArray(value) ? value as Obj : null;
}

/** Set `key` only where the config left it unset: the config's own values win. */
function fill(target: Obj | null, values: Obj): void {
    if (!target) return;
    for (const [key, value] of Object.entries(values)) if (target[key] === undefined) target[key] = value;
}

/** The scales a chart of this type draws, when its config names none. */
function defaultScales(type: string): string[] {
    if (type === 'radar' || type === 'polarArea') return ['r'];
    if (type === 'pie' || type === 'doughnut') return [];
    return ['x', 'y'];
}

const ARCS = new Set(['pie', 'doughnut', 'polarArea']);
/** Drawn with a value on both axes, so both keep their grid. */
const NUMBERS_ACROSS = new Set(['scatter', 'bubble']);

/** One dataset with no colour of its own, given its series colour by its type's convention. */
function colourDataset(dataset: Obj, type: string, colour: string, palette: (i: number) => string, tokens: ChartjsTokens): void {
    if (dataset['backgroundColor'] !== undefined || dataset['borderColor'] !== undefined) return;
    if (ARCS.has(type)) {
        // A slice per point, each its own series; the page's colour between them is the gap.
        const count = (dataset['data'] as unknown[]).length;
        const alpha = type === 'polarArea' ? 0.7 : 1;
        dataset['backgroundColor'] = Array.from({ length: count }, (_, i) => withAlpha(palette(i), alpha));
        dataset['borderColor'] = tokens.background;
        fill(dataset, { borderWidth: 2 });
        return;
    }
    if (type === 'line' || type === 'radar') {
        // The area under a line only shows when `fill` is set; the line itself is solid.
        dataset['borderColor'] = colour;
        dataset['backgroundColor'] = withAlpha(colour, 0.2);
        fill(dataset, { pointBackgroundColor: colour, borderWidth: 2, pointRadius: 2.5, tension: 0.25 });
        return;
    }
    dataset['borderColor'] = colour;
    dataset['backgroundColor'] = type === 'bar' ? colour : withAlpha(colour, 0.6);
    if (type === 'bar') fill(dataset, { borderWidth: 0, borderRadius: 3 });
}

/**
 * `config` in the chat's look: a new config, `config` itself untouched. Every value the
 * config sets stays; what it leaves out is taken from `tokens`.
 *
 * - text in `text`, axis ticks and titles in `muted`, lines in `border`, and a grid for the
 *   values alone, since they are what is read across;
 * - the title and the legend at the start, over the chart; beside it for a pie;
 * - the tooltip on `surface`, with a `border` outline;
 * - the chat's font, on every text: Chart.js resolves a legend's, a title's or an axis's font
 *   against its own defaults, never against `options.font`;
 * - each dataset with no colour of its own in its series colour: the primary, then the
 *   fixed hues (`seriesPalette`) — solid lines and bars, translucent areas and points; one
 *   colour per slice for a pie, a doughnut or a polar area, with the page's colour between
 *   slices. A series past the last hue is drawn in `muted`;
 * - an entrance of 480 ms.
 *
 * The background stays transparent: the chart sits on whatever the bubble is.
 *
 * @example
 * themeChartjsConfig({ type: 'bar', data: { labels: ['a'], datasets: [{ data: [1] }] } }, tokens);
 */
export function themeChartjsConfig(config: ChartjsConfig, tokens: ChartjsTokens): ChartjsConfig {
    // A JSON config copies as JSON; Chart.js also takes ownership of the arrays it is given.
    const out = JSON.parse(JSON.stringify(config)) as ChartjsConfig;
    const options = child(out as unknown as Obj, 'options')!;
    fill(options, { color: tokens.text, borderColor: tokens.border });
    fill(child(options, 'animation'), { duration: 480, easing: 'easeOutQuart' });
    const chartFont = child(options, 'font');
    fill(chartFont, { family: tokens.fontFamily });
    // A font set for the whole chart is the one its texts take.
    const family = chartFont?.['family'] ?? tokens.fontFamily;
    const inFont = (text: Obj | null, ...keys: string[]): void => {
        if (text) for (const key of keys) fill(child(text, key), { family });
    };

    const plugins = child(options, 'plugins');
    if (plugins) {
        const legend = child(plugins, 'legend');
        if (legend) {
            fill(legend, ARCS.has(out.type) ? { position: 'right' } : { align: 'start' });
            fill(child(legend, 'labels'), { color: tokens.text, usePointStyle: true, pointStyle: 'circle', boxWidth: 7, boxHeight: 7, padding: 14 });
            inFont(child(legend, 'labels'), 'font');
        }
        const title = child(plugins, 'title');
        fill(title, { color: tokens.text, align: 'start' });
        inFont(title, 'font');
        if (title) fill(child(title, 'font'), { size: tokens.titleSize ?? 18, weight: 'normal' });
        fill(child(plugins, 'subtitle'), { color: tokens.muted, align: 'start' });
        inFont(child(plugins, 'subtitle'), 'font');
        inFont(child(plugins, 'tooltip'), 'titleFont', 'bodyFont', 'footerFont');
        fill(child(plugins, 'tooltip'), {
            backgroundColor: tokens.surface, titleColor: tokens.text, bodyColor: tokens.text,
            footerColor: tokens.muted, borderColor: tokens.border, borderWidth: 1, cornerRadius: 8, padding: 10,
        });
    }

    const scales = child(options, 'scales');
    if (scales) {
        for (const id of defaultScales(out.type)) if (scales[id] === undefined) scales[id] = {};
        for (const id of Object.keys(scales)) {
            const scale = child(scales, id);
            if (!scale) continue;
            fill(child(scale, 'grid'), { color: tokens.border });
            fill(child(scale, 'border'), { color: tokens.border });
            if (id === (options['indexAxis'] === 'y' ? 'y' : 'x') && !NUMBERS_ACROSS.has(out.type)) fill(child(scale, 'grid'), { display: false });
            fill(child(scale, 'ticks'), { color: tokens.muted, backdropColor: tokens.background });
            fill(child(scale, 'title'), { color: tokens.muted });
            inFont(child(scale, 'ticks'), 'font');
            inFont(child(scale, 'title'), 'font');
            if (id === 'r' || scale['type'] === 'radialLinear') {
                fill(child(scale, 'angleLines'), { color: tokens.border });
                fill(child(scale, 'pointLabels'), { color: tokens.text });
                inFont(child(scale, 'pointLabels'), 'font');
            }
        }
        // A pie with no scales of its own gets none: every key here is drawn as an axis.
        if (Object.keys(scales).length === 0) delete options['scales'];
    }

    const palette = seriesPalette(tokens.primary, darkGround(tokens.background));
    const colourAt = (i: number): string => palette[i] ?? tokens.muted;
    out.data.datasets.forEach((dataset, i) => {
        const type = typeof dataset['type'] === 'string' ? dataset['type'] : out.type;
        colourDataset(dataset, type, colourAt(i), colourAt, tokens);
    });
    return out;
}

/** The fallbacks when a token is not set, or cannot be read (no `getComputedStyle`). */
const TOKENS: Record<Exclude<keyof ChartjsTokens, 'fontFamily' | 'titleSize'>, [string, string]> = {
    text: ['--aparte-text', '#1a1a1a'],
    muted: ['--aparte-text-muted', '#666666'],
    border: ['--aparte-border', '#d0d0d0'],
    surface: ['--aparte-surface-1', '#ffffff'],
    background: ['--aparte-bg', '#ffffff'],
    primary: ['--aparte-primary', '#3b5bdb'],
};

/**
 * The chat's tokens at `host`, as colours a canvas and Chart.js' colour helpers read. A token may be
 * see-through, a `color-mix()` or an `oklch()`, which Chart.js cannot lighten for a hover, so each is
 * resolved by the browser — a probe's computed colour — and painted flat on the page's.
 */
export function readTokens(host: HTMLElement): ChartjsTokens {
    const fontFamily = (typeof getComputedStyle === 'function' ? getComputedStyle(host).fontFamily : '')
        || 'system-ui, sans-serif';
    const fallback = Object.fromEntries(Object.entries(TOKENS).map(([k, [, v]]) => [k, v])) as Omit<ChartjsTokens, 'fontFamily' | 'titleSize'>;
    if (typeof getComputedStyle !== 'function') return { ...fallback, fontFamily };
    const probe = document.createElement('span');
    probe.style.display = 'none';
    host.appendChild(probe);
    const read = ([token, fallbackColour]: [string, string], ground: string): string => {
        probe.style.color = `var(${token}, ${fallbackColour})`;
        return flat(getComputedStyle(probe).color || fallbackColour, ground);
    };
    try {
        const background = read(TOKENS.background, '#ffffff');
        probe.style.fontSize = 'var(--aparte-font-size-lg, 18px)';
        const titleSize = parseFloat(getComputedStyle(probe).fontSize);
        return {
            text: read(TOKENS.text, background), muted: read(TOKENS.muted, background), border: read(TOKENS.border, background),
            surface: read(TOKENS.surface, background), background, primary: read(TOKENS.primary, background),
            fontFamily, ...(titleSize > 0 ? { titleSize } : {}),
        };
    } finally {
        probe.remove();
    }
}
