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
import { seriesPalette } from '@aparte/core/drawing';
import { setupMermaidWith, type MermaidLike } from './core.js';

/** The chat's colours, in the order the palette reads its tokens. */
const LIGHT = ['#f3f1f8', '#1f1a2b', '#5e566f', '#dcd9e1', '#fbfafd', '#7a4d08', '#b3303f'];
const DARK = ['#15111c', '#f3efe8', '#b8adc8', '#2d2933', '#201a2a', '#e4b160', '#ee8790'];

afterEach(() => {
    aparteGlobalConfig.reset();
    document.body.innerHTML = '';
    vi.restoreAllMocks();
});

/** The theme variables Mermaid ends up with, for a chat of these colours. */
async function themeOf(colours: string[], options: Record<string, unknown> = {}, source = 'pie'): Promise<Record<string, string>> {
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
    await aparteGlobalConfig.getCodeLanguageRenderer('mermaid')!.render({ language: 'mermaid', source, display: true, open: false, host, config: aparteGlobalConfig });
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
        for (let i = 1; i <= 12; i++) expect(contrast(rgb(vars[`pie${i}`]!), ground), `slice ${i} on the page`).toBeGreaterThanOrEqual(3);
        expect([vars['pieStrokeColor'], vars['pieOuterStrokeColor']]).toEqual([colours[0], colours[0]]);
    });

    it('writes on a mind map, a timeline and a git graph in an ink made for each colour', async () => {
        const vars = await themeOf(colours);
        for (let i = 0; i < 12; i++) {
            expect(contrast(rgb(vars[`cScaleLabel${i}`]!), rgb(vars[`cScale${i}`]!)), `branch ${i}`).toBeGreaterThanOrEqual(4.5);
            expect(contrast(rgb(vars[`cScaleLabel${i}`]!), rgb(vars[`cScalePeer${i}`]!)), `event ${i}`).toBeGreaterThanOrEqual(4.5);
            // The branch itself, a thick line on the page.
            expect(contrast(rgb(vars[`cScale${i}`]!), ground), `line ${i}`).toBeGreaterThanOrEqual(3);
        }
        // A timeline draws its axis in the label's ink, which is the page's own colour here.
        expect(mermaid.mermaidAPI.getConfig().themeCSS).toContain(`.lineWrapper line { stroke: ${colours[2]}; }`);
        // Mermaid brightens a timeline's events by a fifth: measured at 3.4:1 on a dark page.
        expect(mermaid.mermaidAPI.getConfig().themeCSS).toContain('.eventWrapper { filter: none; }');
        for (let i = 0; i < 8; i++) expect(contrast(rgb(vars[`gitBranchLabel${i}`]!), rgb(vars[`git${i}`]!)), `git ${i}`).toBeGreaterThanOrEqual(4.5);
    });

    it('writes on every kind of Gantt task, and draws the grid as the chat draws its lines', async () => {
        const vars = await themeOf(colours);
        const words = rgb(vars['taskTextDarkColor']!);
        for (const task of ['taskBkgColor', 'activeTaskBkgColor', 'doneTaskBkgColor', 'critBkgColor']) {
            expect(contrast(words, rgb(vars[task]!)), task).toBeGreaterThanOrEqual(4.5);
            expect(contrast(rgb(vars[task]!), ground), `${task} on the page`).toBeGreaterThanOrEqual(3);
        }
        expect(contrast(rgb(vars['taskTextOutsideColor']!), ground), 'a name too long for its bar').toBeGreaterThanOrEqual(4.5);
        expect(contrast(rgb(vars['taskTextClickableColor']!), rgb(vars['taskBkgColor']!)), 'a task with a link').toBeGreaterThanOrEqual(4.5);
        expect(vars['gridColor']).toBe(colours[3]);
        // Its lines take the axis's `currentColor`, black in an image, unless told by a rule.
        expect(mermaid.mermaidAPI.getConfig().themeCSS).toContain(`.grid .tick line { stroke: ${colours[3]}; }`);
        expect(vars['todayLineColor']).toBe(colours[6]);
    });

    it('draws a box on the paper, with an edge that is seen', async () => {
        const vars = await themeOf(colours);
        expect([vars['mainBkg'], vars['actorBkg']]).toEqual([colours[4], colours[4]]);
        for (const edge of ['nodeBorder', 'actorBorder']) expect(contrast(rgb(vars[edge]!), rgb(colours[4]!)), edge).toBeGreaterThanOrEqual(3);
    });

    it('takes the colours the chart plugins give their series', async () => {
        const vars = await themeOf(colours);
        // The ones that already read are the same to the letter; the others go towards the ink.
        const same = seriesPalette(colours[5]!, _name === 'dark').filter((colour, i) => vars[`pie${i + 1}`] === colour);
        expect(same.length).toBeGreaterThanOrEqual(3);
    });
});

describe('a caller who sets the colours', () => {
    it('keeps the ones it names', async () => {
        expect((await themeOf(DARK, { mermaid: { themeVariables: { pie1: '#123456' } } }))['pie1']).toBe('#123456');
        await themeOf(LIGHT, { mermaid: { themeVariables: { gridColor: '#ff0000' }, themeCSS: '.grid .tick line { stroke: #00ff00; }' } });
        const css = String(mermaid.mermaidAPI.getConfig().themeCSS);
        // Its variable, then its rule: the last word is the app's.
        expect(css.indexOf('stroke: #ff0000')).toBeGreaterThan(-1);
        expect(css.indexOf('stroke: #00ff00')).toBeGreaterThan(css.indexOf('stroke: #ff0000'));
    });

    it.each(['primaryColor', 'secondaryColor', 'tertiaryColor'])('keeps what Mermaid makes of its own %s', async (name) => {
        const own = await themeOf(LIGHT, { mermaid: { themeVariables: { [name]: '#ffccaa' } } });
        expect(own[{ primaryColor: 'pie1', secondaryColor: 'pie2', tertiaryColor: 'pie3' }[name]!]).toBe('#ffccaa');
        // Nothing of the plugin's own in the middle of it.
        expect(own['doneTaskBkgColor']).toBe('lightgrey');
        expect(String(mermaid.mermaidAPI.getConfig().themeCSS)).not.toContain('.eventWrapper');
    });

    it("leaves a diagram its own `%%{init}%%`", async () => {
        const own = await themeOf(LIGHT, {}, '%%{init: {"themeVariables": {"primaryColor": "#ff0000"}}}%%\npie');
        expect(own['pie1']).toBe(LIGHT[4]);
    });
});

describe('a chat whose tokens are see-through', () => {
    it('still tells a finished task and an active one from the page', async () => {
        const vars = await themeOf(['#0a0a0a', '#fafafa', 'rgba(255, 255, 255, 0.6)', 'rgba(255, 255, 255, 0.1)', '#111111', 'rgba(80, 160, 255, 0.8)', '#f87171']);
        expect(contrast(rgb(vars['doneTaskBkgColor']!), rgb('#0a0a0a'))).toBeGreaterThanOrEqual(3);
        expect(contrast(rgb(vars['activeTaskBkgColor']!), rgb('#0a0a0a'))).toBeGreaterThanOrEqual(3);
        expect(vars['gridColor'], 'a see-through line keeps its colour').toBe('#232323');
    });
});
