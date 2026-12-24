/**
 * The words of a pie, a Gantt chart, a mind map, a timeline and a git graph read on their
 * ground, in a light chat and in a dark one.
 *
 * Mermaid's base theme makes what it is not given: a pie's slices and a mind map's branches out
 * of the chat's surfaces, darkened by 75 points when the chat is dark — black on near-black —,
 * a done task in `lightgrey` under pale letters, a critical one in pure `red`. Asked of the real
 * Mermaid, since what it derives, and what it lets a caller keep, is what went wrong.
 */
import { describe, it, expect, afterEach, vi } from 'vitest';
import mermaid from 'mermaid';
import { aparteGlobalConfig } from '@aparte/core';
import { setupMermaidWith, type MermaidLike } from './core.js';

/** The chat's colours, in the order the palette reads its tokens. */
const LIGHT = ['#f6f2ea', '#241f2b', '#6d6479', '#e5ddce', '#efe9dd', '#fffdf8', '#b07d33', '#dc2626'];
const DARK = ['#17141c', '#f2eee7', '#a89bb6', '#342a40', '#2a2333', '#211b28', '#d9a24b', '#f87171'];

afterEach(() => {
    aparteGlobalConfig.reset();
    document.body.innerHTML = '';
    vi.restoreAllMocks();
});

/** The theme variables Mermaid ends up with, for a chat of these colours. */
async function themeOf(colours: string[], options: Record<string, unknown> = {}): Promise<Record<string, string>> {
    let canvas = '';
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
        get fillStyle() { return canvas; }, set fillStyle(v: string) { canvas = v; },
    } as unknown as CanvasRenderingContext2D);
    // jsdom resolves no `var()`: stand in for the browser's computed colour, one token after the other.
    let read = 0;
    vi.spyOn(window, 'getComputedStyle').mockImplementation(() => ({ color: colours[read++ % colours.length] }) as CSSStyleDeclaration);
    let given: Record<string, unknown> = {};
    const stand: MermaidLike = {
        initialize: (config) => { given = config; },
        parse: () => Promise.resolve(true),
        render: () => Promise.resolve({ svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 9 9"><path/></svg>', diagramType: 'pie' }),
    };
    setupMermaidWith(stand, options);
    const host = document.body.appendChild(document.createElement('div')).appendChild(document.createElement('code'));
    await aparteGlobalConfig.getCodeLanguageRenderer('mermaid')!.render({ language: 'mermaid', source: 'pie', display: true, open: false, host, config: aparteGlobalConfig });
    vi.restoreAllMocks();
    mermaid.initialize(given);
    return mermaid.mermaidAPI.getConfig().themeVariables as Record<string, string>;
}

type Rgb = [number, number, number];
const rgb = (hex: string): Rgb => {
    const full = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/i.test(hex) ? hex.replace(/[0-9a-f]/gi, '$&$&') : hex;
    expect(full, 'a colour Mermaid was given, as hex').toMatch(/^#[0-9a-f]{6}$/i);
    return [1, 3, 5].map((i) => parseInt(full.slice(i, i + 2), 16)) as Rgb;
};
const over = (top: Rgb, ground: Rgb, alpha: number): Rgb => top.map((c, i) => c * alpha + ground[i]! * (1 - alpha)) as Rgb;
const light = (c: Rgb): number => c.map((v) => v / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
    .reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i]!, 0);
const contrast = (a: Rgb, b: Rgb): number => {
    const [x, y] = [light(a), light(b)].sort((p, q) => q - p) as [number, number];
    return (x + 0.05) / (y + 0.05);
};

describe.each([['light', LIGHT], ['dark', DARK]])('a diagram in a %s chat', (_name, colours) => {
    const ground = rgb(colours[0]!);

    it('tells the slices of a pie from the page and from their neighbour, and their figures read', async () => {
        const vars = await themeOf(colours);
        for (let i = 1; i <= 12; i++) {
            const slice = over(rgb(vars[`pie${i}`]!), ground, Number(vars['pieOpacity']));
            expect(contrast(rgb(vars['pieSectionTextColor']!), slice), `figure on slice ${i}`).toBeGreaterThanOrEqual(4.5);
            expect(vars[`pie${i}`], `slice ${i} and the next`).not.toBe(vars[`pie${(i % 12) + 1}`]);
        }
        expect(contrast(rgb(vars['pie1']!), ground)).toBeGreaterThanOrEqual(2);
        expect([vars['pieStrokeColor'], vars['pieOuterStrokeColor']]).toEqual([colours[0], colours[3]]);
    });

    it('writes on a mind map, a timeline and a git graph in an ink made for each colour', async () => {
        const vars = await themeOf(colours);
        for (let i = 0; i < 12; i++) {
            expect(contrast(rgb(vars[`cScaleLabel${i}`]!), rgb(vars[`cScale${i}`]!)), `branch ${i}`).toBeGreaterThanOrEqual(4.5);
            expect(contrast(rgb(vars[`cScaleLabel${i}`]!), rgb(vars[`cScalePeer${i}`]!)), `event ${i}`).toBeGreaterThanOrEqual(4.5);
            // The branch itself, a thick line on the page.
            expect(contrast(rgb(vars[`cScale${i}`]!), ground), `line ${i}`).toBeGreaterThanOrEqual(2);
            // A timeline draws its axis in the label's ink, on the page.
            expect(contrast(rgb(vars[`cScaleLabel${i}`]!), ground), `axis ${i}`).toBeGreaterThanOrEqual(4.5);
        }
        for (let i = 0; i < 8; i++) expect(contrast(rgb(vars[`gitBranchLabel${i}`]!), rgb(vars[`git${i}`]!)), `git ${i}`).toBeGreaterThanOrEqual(4.5);
    });

    it('writes on every kind of Gantt task, and draws the grid as the chat draws its lines', async () => {
        const vars = await themeOf(colours);
        const words = rgb(vars['taskTextDarkColor']!);
        for (const task of ['taskBkgColor', 'activeTaskBkgColor', 'doneTaskBkgColor', 'critBkgColor']) {
            expect(contrast(words, rgb(vars[task]!)), task).toBeGreaterThanOrEqual(4.5);
        }
        expect(contrast(rgb(vars['taskTextClickableColor']!), rgb(vars['taskBkgColor']!)), 'a task with a link').toBeGreaterThanOrEqual(4.5);
        expect(vars['gridColor']).toBe(colours[3]);
        // Its lines take the axis's `currentColor`, black in an image, unless told by a rule.
        expect(mermaid.mermaidAPI.getConfig().themeCSS).toContain(`.grid .tick line { stroke: ${colours[3]}; }`);
        expect(vars['todayLineColor']).toBe(colours[7]);
        expect(vars['critBorderColor']).toBe(colours[7]);
    });
});

describe('a caller who sets the colours', () => {
    it('keeps the ones it names, and what Mermaid makes of its own primary', async () => {
        expect((await themeOf(DARK, { mermaid: { themeVariables: { pie1: '#123456' } } }))['pie1']).toBe('#123456');
        // Its primary was the source of the slices and the branches: it still is.
        const own = await themeOf(LIGHT, { mermaid: { themeVariables: { primaryColor: '#ffccaa' } } });
        expect(own['pie1']).toBe('#ffccaa');
    });
});
