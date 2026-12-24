/**
 * The colours of a chart's series are core's (`@aparte/core/drawing`), the same for every plugin
 * that draws one. What is here is what Chart.js asks on top: a colour made see-through, and the ink
 * that reads on it.
 */
export { SERIES_HUES, seriesPalette } from '@aparte/core/drawing';

type Rgb = [number, number, number];

/** `#rgb`, `#rrggbb`, `rgb()`/`rgba()` → 0–255 channels; `null` for anything else. */
export function parseColor(color: string): Rgb | null {
    const value = color.trim().toLowerCase();
    const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/.exec(value)?.[1];
    if (hex) {
        const full = hex.length === 3 ? hex.split('').map((c) => c + c).join('') : hex;
        return [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16)) as Rgb;
    }
    const rgb = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)/.exec(value);
    if (rgb) return [Number(rgb[1]), Number(rgb[2]), Number(rgb[3])];
    return null;
}

/** `color` at `alpha`, or `color` itself when it cannot be read (a keyword, `oklch()`…). */
export function withAlpha(color: string, alpha: number): string {
    const rgb = parseColor(color);
    return rgb ? `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${alpha})` : color;
}

/** WCAG's relative luminance; `null` when the colour cannot be read. */
function luminance(color: string): number | null {
    const rgb = parseColor(color)?.map((c) => c / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return rgb ? 0.2126 * rgb[0]! + 0.7152 * rgb[1]! + 0.0722 * rgb[2]! : null;
}

/** Whether a ground is dark, so the hues made for one are used. One it cannot read is taken for light. */
export const darkGround = (color: string): boolean => (luminance(color) ?? 1) < 0.18;

/** Black or white, whichever reads better on `color`. */
export const inkOn = (color: string): string => ((luminance(color) ?? 0) > 0.18 ? '#15111c' : '#ffffff');
