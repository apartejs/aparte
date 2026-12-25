/**
 * Colours for `/compose/`: how hard two of them are to read on one another, and a whole palette from one.
 *
 * The palette is made in OKLCH, where the same lightness looks as light in every hue: a yellow and a blue give two palettes
 * a person reads as well.
 */
export type Hex = `#${string}`;
const channel = (v: number): number => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const linear = (hex: string): [number, number, number] => [1, 3, 5].map((i) => channel(parseInt(hex.slice(i, i + 2), 16) / 255)) as [number, number, number];

/** WCAG's ratio, 1 to 21. A text wants 4.5. */
export function contrast(a: string, b: string): number {
    const light = (hex: string): number => { const [r, g, u] = linear(hex); return 0.2126 * r + 0.7152 * g + 0.0722 * u; };
    const [x, y] = [light(a), light(b)];
    return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

/** Lightness 0 to 1, chroma, and hue in radians. */
export function toOklch(hex: string): [l: number, c: number, h: number] {
    const [r, g, b] = linear(hex);
    const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b), m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b), s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
    const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
    return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, Math.hypot(A, B), Math.atan2(B, A)];
}
/** The nearest colour a screen has: the hue and the lightness stay, the chroma gives way. */
export function fromOklch(L: number, C: number, h: number): Hex {
    for (let c = C; ; c -= 0.004) {
        const chroma = Math.max(c, 0), a = chroma * Math.cos(h), b = chroma * Math.sin(h);
        const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3, m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3, s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
        const rgb = [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s];
        if (c > 0 && rgb.some((v) => v < -0.0005 || v > 1.0005)) continue;
        return `#${rgb.map((v) => { const x = Math.min(1, Math.max(0, v)); return Math.round((x <= 0.0031308 ? x * 12.92 : 1.055 * x ** (1 / 2.4) - 0.055) * 255).toString(16).padStart(2, '0'); }).join('')}`;
    }
}

/** The one of two inks that reads better on a fill. */
export const inkOn = (fill: string): Hex => (contrast(fill, '#ffffff') >= contrast(fill, '#14101c') ? '#ffffff' : '#14101c');

/** Moves a colour toward black or white, its hue kept, until it reads on every one of `grounds`. */
export function readable(hex: string, grounds: readonly string[], dark: boolean): Hex {
    const [, c, h] = toOklch(hex);
    let [l] = toOklch(hex), found = hex as Hex;
    while (grounds.some((ground) => contrast(found, ground) < 4.5) && (dark ? l < 1 : l > 0)) { l += dark ? 0.01 : -0.01; found = fromOklch(l, c, h); }
    return found;
}

export interface Palette { ground: Hex; raised: Hex; hollow: Hex; line: Hex; text: Hex; quiet: Hex; accent: Hex; onAccent: Hex }
/** Grounds, lines and inks that go with one colour, each a breath of its hue. */
export function matching(accent: string, dark: boolean): Palette {
    const [, c, h] = toOklch(accent), breath = Math.min(c, 0.16) / 0.16;
    const tone = (l: number, chroma: number): Hex => fromOklch(l, chroma * breath, h);
    const [ground, raised, hollow] = dark ? [tone(0.185, 0.02), tone(0.235, 0.024), tone(0.29, 0.028)] : [tone(0.965, 0.012), tone(0.99, 0.004), tone(0.925, 0.024)];
    const strong = readable(accent, [ground, raised], dark);
    return {
        ground, raised, hollow, line: dark ? tone(0.37, 0.03) : tone(0.87, 0.026), text: dark ? tone(0.95, 0.012) : tone(0.235, 0.035),
        quiet: readable(dark ? tone(0.76, 0.028) : tone(0.47, 0.035), [ground, raised, hollow], dark), accent: strong, onAccent: inkOn(strong),
    };
}
