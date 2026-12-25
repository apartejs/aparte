/**
 * `@aparte/core/drawing`: what a drawing reads of the chat's look.
 *
 * A chart or a diagram has colours of its own, which no stylesheet changes under it: its renderer
 * reads them once, and has to be told when they change. Nothing here defines an element or loads
 * another file of core, so a renderer takes it for what it weighs.
 *
 * @packageDocumentation
 */

/** What changes the colours a chat is drawn in: its light or dark, its skin and its palette. */
const LOOK = ['data-aparte-theme', 'data-aparte-skin', 'data-aparte-palette'];

/**
 * Call `changed` when the look of the chat may have: `data-aparte-theme`, `data-aparte-skin` or
 * `data-aparte-palette`, on the page or on any element of it, and the system's colour scheme.
 *
 * ```ts
 * const watch = watchTheme(() => { for (const chart of charts) redraw(chart); });
 * const root = element.getRootNode();
 * if (root instanceof ShadowRoot) watch.add(root);   // the page's observer does not see inside
 * // when the last chart is gone
 * watch.stop();
 * ```
 *
 * The colours may be the same after as before: compare what you read, and draw again if it moved.
 */
export function watchTheme(changed: () => void): { add: (root: ShadowRoot) => void; stop: () => void } {
    if (typeof MutationObserver === 'undefined' || typeof document === 'undefined') return { add: () => {}, stop: () => {} };
    const observer = new MutationObserver(changed);
    const options: MutationObserverInit = { attributes: true, subtree: true, attributeFilter: LOOK };
    observer.observe(document.documentElement, options);
    const media = typeof matchMedia === 'function' ? matchMedia('(prefers-color-scheme: dark)') : null;
    media?.addEventListener?.('change', changed);
    return {
        add: (root) => observer.observe(root, options),
        stop: () => { observer.disconnect(); media?.removeEventListener?.('change', changed); },
    };
}

type Rgba = [number, number, number, number];
type Rgb = [number, number, number];

/** Red, green, blue (0–255) and opacity (0–1) of a hex, an `rgb()` or a `color(srgb …)`, the ways a browser writes a computed colour. */
function channels(color: string): Rgba | null {
    const value = color.trim().toLowerCase();
    if (/^#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/.test(value)) {
        const digits = value.length < 6 ? value.slice(1).replace(/./g, '$&$&') : value.slice(1);
        const [r, g, b, a = 255] = digits.match(/../g)!.map((pair) => parseInt(pair, 16));
        return [r!, g!, b!, a / 255];
    }
    const [, kind, list] = /^(rgba?\(|color\(srgb )([^()]*)\)$/.exec(value) ?? [];
    if (!kind || list === undefined) return null;
    const parts = list.split(/[\s,/]+/).filter(Boolean);
    const [r, g, b, a = 1] = parts.map((part, i) => (part === 'none' ? 0 : parseFloat(part) * (part.endsWith('%') ? (i === 3 ? 0.01 : kind.startsWith('rgb') ? 2.55 : 0.01) : 1)));
    if (![r, g, b, a].every((n) => Number.isFinite(n))) return null;
    const scale = kind.startsWith('rgb') ? 1 : 255;
    return [r! * scale, g! * scale, b! * scale, a];
}

const hex = (rgb: ArrayLike<number>): string => `#${[0, 1, 2].map((i) => Math.min(255, Math.max(0, Math.round(rgb[i]!))).toString(16).padStart(2, '0')).join('')}`;

/**
 * `color` as it looks painted on `ground`: the plain hex a canvas, or a library with a colour
 * parser of its own, can read. The chat's lines are see-through (`--aparte-border`), and any token
 * may be a `color-mix()` or an `oklch()`, which such a library takes for no colour at all.
 *
 * Give it computed colours. One it cannot read is painted by the browser, on a canvas of one pixel;
 * with no browser to ask, it comes back as it was given.
 */
export function flat(color: string, ground: string): string {
    const top = channels(color), under = channels(ground);
    if (top && (under || top[3] === 1)) return hex([0, 1, 2].map((i) => top[i]! * top[3] + (under ? under[i]! : 0) * (1 - top[3])));
    const paint = typeof document === 'undefined' ? null : document.createElement('canvas').getContext?.('2d', { willReadFrequently: true });
    if (!paint?.getImageData) return color;
    for (const layer of [ground, color]) {
        paint.fillStyle = layer;
        paint.fillRect(0, 0, 1, 1);
    }
    return hex(paint.getImageData(0, 0, 1, 1).data);
}

/**
 * The colours of the series of a chart after the brand's, for a light page: violet, orange, teal,
 * green, plum, blue, rose, yellow. Each reads at 3 to 1 or better on the page and on the paper.
 */
export const SERIES_HUES = ['#674fbd', '#c2610c', '#007a86', '#1f7a3d', '#a04a9c', '#2269c4', '#c03a63', '#a87900'] as const;
/** The same eight, in the same order, for a dark page: the hue stays, the lightness rises. */
export const SERIES_HUES_DARK = ['#8a63d2', '#e58a3c', '#4cc9c4', '#5fd090', '#b877bd', '#7ab4f0', '#d25f80', '#c79a2a'] as const;

/** Series in one chart, the brand's among them. */
const MAX_SERIES = 8;
/** How far two neighbours stand apart (OKLab ×100): to the eye, then to an eye that confuses red and green. */
const APART = 15, APART_CVD = 8;
/** A brand less coloured than this is a grey, near no hue; around another, this much of the wheel (radians) is left out. */
const GREY = 0.04, NEAR = 0.6;

const toLinear = (c: number): number => (c / 255 <= 0.04045 ? c / 3294.6 : ((c / 255 + 0.055) / 1.055) ** 2.4);
/** Machado, Oliveira & Fernandes (2009), severity 1, on linear sRGB. */
const CVD = {
    protan: [[0.152286, 1.052583, -0.204868], [0.114503, 0.786281, 0.099216], [-0.003882, -0.048116, 1.051998]],
    deutan: [[0.367322, 0.860646, -0.227968], [0.280085, 0.672501, 0.047413], [-0.011820, 0.042940, 0.968881]],
};

/** A colour in OKLab, where a distance is a difference a person sees; as seen through `kind`, when given. */
function oklab(rgb: ArrayLike<number>, kind?: keyof typeof CVD): Rgb {
    let lin = [0, 1, 2].map((i) => toLinear(rgb[i]!));
    if (kind) lin = CVD[kind].map((row) => Math.min(1, Math.max(0, row[0]! * lin[0]! + row[1]! * lin[1]! + row[2]! * lin[2]!)));
    const [r, g, b] = lin as Rgb;
    const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
    const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
    const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
    return [
        0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s,
        1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s,
        0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s,
    ];
}
const distance = (a: ArrayLike<number>, b: ArrayLike<number>, kind?: keyof typeof CVD): number => {
    const [x, y] = [oklab(a, kind), oklab(b, kind)];
    return 100 * Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]);
};

const palettes = new Map<string, string[]>();

/**
 * The colours of the series of a chart: the brand's (`--aparte-primary`, as a computed colour), then
 * up to seven hues, for a light page or, with `dark`, for a dark one.
 *
 * A hue near the brand's is left out, since a series would read as the brand's; each next one stands
 * apart from the one before it, for every eye. They are chosen once for both pages: a series keeps
 * its hue when the page turns dark. The list may be shorter than the series of a chart: draw the
 * ones past its end in the muted ink rather than in a colour used twice.
 */
export function seriesPalette(primary: string, dark = false): string[] {
    const key = `${primary} ${dark}`;
    const known = palettes.get(key);
    if (known) return known;
    const hues = dark ? SERIES_HUES_DARK : SERIES_HUES;
    let left = SERIES_HUES.map((day, i) => ({ hue: hues[i]!, day: channels(day)!, night: channels(SERIES_HUES_DARK[i]!)! }));
    const brand = channels(primary);
    if (brand) {
        const angle = ([, a, b]: Rgb): number => Math.atan2(b, a);
        const own = oklab(brand);
        const coloured = Math.hypot(own[1], own[2]) >= GREY;
        left = left.filter(({ day, night }) => {
            const turn = Math.abs(angle(own) - angle(oklab(day)));
            return !(coloured && Math.min(turn, 2 * Math.PI - turn) <= NEAR) && distance(dark ? night : day, brand) >= APART;
        });
    }
    const palette: string[] = [primary];
    let previous = left.shift();
    while (previous) {
        palette.push(previous.hue);
        if (palette.length === MAX_SERIES || left.length === 0) break;
        const { day, night } = previous;
        const gap = (next: typeof left[number]): number => Math.min(...(['protan', 'deutan'] as const).flatMap((kind) => [distance(next.day, day, kind), distance(next.night, night, kind)]));
        let at = left.findIndex((next) => distance(next.day, day) >= APART && distance(next.night, night) >= APART && gap(next) >= APART_CVD);
        // Nothing ideal is left: the one that stands out most, rather than a colour used twice.
        if (at < 0) at = left.reduce((best, next, i) => (gap(next) > gap(left[best]!) ? i : best), 0);
        [previous] = left.splice(at, 1);
    }
    if (palettes.size > 32) palettes.clear();
    palettes.set(key, palette);
    return palette;
}
