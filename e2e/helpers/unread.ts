/** What a page writes that is hard to read: the text axe finds under 4.5 to 1, and the text it leaves unread. */
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import type { Page } from '@playwright/test';

const from = createRequire(import.meta.url);
/** axe, as a script to run in the page before `unread`. */
export const AXE = readFileSync(createRequire(from.resolve('@axe-core/playwright')).resolve('axe-core/axe.min.js'), 'utf8');

/** What reads under 4.5 (3 for a large text) in `inside`. */
export const unread = (page: Page, inside = 'body'): Promise<string[]> => page.evaluate(async (where) => {
    interface Node { html: string; target: string[]; any: { data?: { fgColor?: string; bgColor?: string; contrastRatio?: number } }[] }
    const { axe } = window as unknown as { axe: { run(where: string, options: object): Promise<Record<'violations' | 'incomplete', { nodes: Node[] }[]>> } };
    const { violations, incomplete } = await axe.run(where, { runOnly: ['color-contrast'], resultTypes: ['violations', 'incomplete'] });
    const plain = violations.flatMap((one) => one.nodes).map((node) => `${node.any[0]?.data?.fgColor} on ${node.any[0]?.data?.bgColor}: ${node.any[0]?.data?.contrastRatio} in ${node.html.slice(0, 120)}`);
    const paint = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!;
    const read = (color: string, ground = '#fff'): number[] => {
        for (const layer of [ground, color]) { paint.fillStyle = layer; paint.fillRect(0, 0, 1, 1); }
        return [...paint.getImageData(0, 0, 1, 1).data].slice(0, 3);
    };
    const light = (rgb: number[]): number => {
        const [r, g, b] = rgb.map((v) => v / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
        return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
    };
    /** The panes between the words and that ground: a see-through ground, on an element or in a layer it draws under what it holds. */
    const panes = (from: Element, to: Element | null): string[] => {
        const found: string[] = [];
        for (let one: Element | null = from; one && one !== to; one = one.parentElement) {
            const layer = getComputedStyle(one, '::before'), own = getComputedStyle(one).backgroundColor;
            if (layer.content !== 'none' && layer.position === 'absolute' && layer.zIndex === '-1' && !/, 0\)$/.test(layer.backgroundColor)) found.push(layer.backgroundColor);
            if (!/, 0\)$/.test(own)) found.push(own);
        }
        return found.reverse();
    };
    // What axe leaves unread, over a gradient or a mark drawn by `::before`: against the first ground under it, at its worst colour.
    const unsure = incomplete.flatMap((one) => one.nodes).flatMap((node) => {
        const el = document.querySelector(node.target[0]!);
        const solid = (color: string): boolean => !/rgba|\/ /.test(color);
        /** The first full colour behind: an element's own, or the plate a skin draws in `::before` and names. */
        const behind = (from: Element | null): string => {
            for (let one = from; one; one = one.parentElement) {
                const style = getComputedStyle(one), plate = style.getPropertyValue('--aparte-skin-plate').trim();
                if (plate) return plate;
                if (solid(style.backgroundColor)) return style.backgroundColor;
            }
            return '#fff';
        };
        let under = el;
        while (under && !getComputedStyle(under).backgroundImage.includes('gradient') && !solid(getComputedStyle(under).backgroundColor)) under = under.parentElement;
        const stops = under && getComputedStyle(under).backgroundImage.match(/(?:rgba?|color|oklch|oklab)\([^)]+\)/g);
        if (!el) return [];
        const ground = behind(el);
        const above = (colour: string): number[] => panes(el, under).reduce<number[]>((rgb, pane) => read(pane, `rgb(${rgb.join()})`), read(colour));
        const grounds = stops?.length && !getComputedStyle(el!).getPropertyValue('--aparte-skin-plate') ? stops.map((stop) => `rgb(${read(stop, ground).join()})`) : [ground];
        const ink = light(read(getComputedStyle(el).color));
        const worst = Math.min(...grounds.map((ground) => {
            const [low, high] = [ink, light(above(ground))].sort((a, b) => a - b);
            return (high! + 0.05) / (low! + 0.05);
        }));
        return worst < 4.5 ? [`${worst.toFixed(2)} on ${grounds.join(' or ')} in ${el.outerHTML.slice(0, 120)}`] : [];
    });
    return [...plain, ...unsure];
}, inside);
