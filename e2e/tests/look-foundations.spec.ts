/**
 * What every part of the chat shares: the room a label has, one stroke for every glyph and three sizes,
 * what tells a hovered row from a chosen one, the typeface, how a folded block opens.
 *
 * Runs on `vanilla-dist`, for the sheets as they are published; it draws its own pages.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, test, type Page } from '@playwright/test';
import { coreInPage, drawScene, SCENES } from '../tools/scenes.mjs';

const built = (path: string): string => readFileSync(fileURLToPath(new URL(`../../packages/${path}`, import.meta.url)), 'utf8');
// Read when a test runs: the list of the tests is asked for where nothing is built.
let whole = '', core = '';
test.beforeAll(() => { whole = built('plugins/kit/dist/index.css'); core = built('core/dist/index.css'); });

let js = '';
test.beforeAll(async () => { js = await coreInPage(); });
test.use({ viewport: { width: 1000, height: 800 }, contextOptions: { reducedMotion: 'reduce' } });

/** One element, at the end of the page, and what the browser makes of it. */
const drawn = (page: Page, html: string, ...props: string[]): Promise<string[]> => page.evaluate(([markup, names]) => {
    document.body.insertAdjacentHTML('beforeend', markup as string);
    const style = getComputedStyle(document.body.lastElementChild!);
    return (names as string[]).map((name) => style.getPropertyValue(name));
}, [html, props] as const);

test('a label keeps 12px on each side of a button, 8px in a small one', async ({ page }) => {
    await drawScene(page, js, whole, 'parts');
    for (const [size, room] of [['', '12px'], [' aparte-btn--sm', '8px'], [' aparte-btn--lg', '14px']]) {
        expect(await drawn(page, `<button class="aparte-btn aparte-btn--surface${size}">Save</button>`, 'padding-left', 'padding-right'), size || 'default').toEqual([room, room]);
    }
    expect(await drawn(page, '<input class="aparte-field">', 'padding-left')).toEqual(['12px']);
});

for (const [name, sheet, kit] of [['with our kit', () => whole, true], ['without a kit', () => core, false]] as const) {
    test(`every glyph is drawn with the same stroke, in three sizes, ${name}`, async ({ page }) => {
        const sizes = new Set<string>();
        const read = () => page.evaluate(() => [...document.querySelectorAll('svg.aparte-icon')].filter((svg) => svg.getBoundingClientRect().width > 0).map((svg) => ({
            size: `${svg.getBoundingClientRect().width}`, stroke: getComputedStyle(svg).strokeWidth, still: [...svg.children].every((part) => getComputedStyle(part).vectorEffect === 'non-scaling-stroke'), send: !!svg.closest('aparte-composer-send'),
        })));
        for (const scene of ['chat', 'branches', 'row menu', 'launcher', 'approval', 'around'] satisfies (keyof typeof SCENES)[]) {
            await drawScene(page, js, sheet(), scene, { kit });
            const glyphs = await read();
            for (const glyph of glyphs) {
                expect(glyph, scene).toMatchObject({ stroke: '1.5px', still: true });
                if (!glyph.send) sizes.add(glyph.size);
                else expect(['16', '18'], `Send, ${scene}`).toContain(glyph.size);
            }
        }
        expect([...sizes].sort().filter((size) => !['14', '16', '18'].includes(size)), 'glyphs of another size').toEqual([]);
        await page.addStyleTag({ content: ':root { --aparte-icon-stroke: 1.33px; }' });
        expect(new Set((await read()).map((glyph) => glyph.stroke))).toEqual(new Set(['1.33px']));
    });
}

test('a dead arrow has no ground', async ({ page }) => {
    await drawScene(page, js, whole, 'parts');
    const [ground] = await drawn(page, '<button class="aparte-btn aparte-btn--icon" disabled>x</button>', 'background-color');
    expect(ground).toBe('rgba(0, 0, 0, 0)');
    const [filled] = await drawn(page, '<button class="aparte-btn aparte-btn--solid aparte-btn--primary" disabled>x</button>', 'background-color');
    expect(filled, 'one that had a ground keeps a neutral one').toBe('rgb(232, 228, 240)');
});

test('hover and selected are two grounds', async ({ page }) => {
    await drawScene(page, js, whole, 'parts');
    const at = (state: string): Promise<string> => page.evaluate((name) => {
        const probe = document.body.appendChild(document.createElement('i'));
        probe.style.backgroundColor = `var(${name})`;
        return getComputedStyle(probe).backgroundColor;
    }, state);
    const pairs = [['--aparte-btn-bg-hover', '--aparte-btn-bg-active'], ['--aparte-btn-bg-hover', '--aparte-btn-bg-toggled'], ['--aparte-conv-item-bg-hover', '--aparte-tint-strong']];
    for (const [hover, chosen] of pairs) expect(await at(hover!), `${hover} against ${chosen}`).not.toBe(await at(chosen!));
});

test("every surface writes in the chat's font", async ({ page }) => {
    await page.setContent(`<!doctype html><style>${whole}</style><style>body { font-family: Georgia; } :root { --aparte-font-family: Verdana; }</style>
        <aparte-chat></aparte-chat><div data-aparte-chat></div><div class="aparte-app-shell"></div><div class="aparte-sidebar"></div><div class="aparte-app-header"></div><aparte-launcher></aparte-launcher>
        <aparte-conversation-list></aparte-conversation-list><div class="aparte-toasts"></div><div class="aparte-popover"></div><div class="aparte-menu"></div><div class="aparte-dialog"></div>`);
    const faces = await page.evaluate(() => [...document.body.children].map((el) => [el.getAttribute('class') ?? el.localName, getComputedStyle(el).fontFamily]));
    expect(faces.length).toBe(11);
    expect(faces.filter(([, family]) => family !== 'Verdana')).toEqual([]);
});

test('without a kit, a square theme squares every button', async ({ page }) => {
    await drawScene(page, js, core, 'row menu', { kit: false });
    await page.addStyleTag({ content: ':root, aparte-chat { --aparte-radius-unit: 0px; }' });
    // But one asked to be round, whose corner is a setting of its own (`--aparte-radius-full`).
    const corners = await page.evaluate(() => [...document.querySelectorAll('.aparte-n-btn:not(.aparte-n-btn--round), .aparte-n-item, .aparte-n-menu')].map((el) => `${el.className}: ${getComputedStyle(el).borderTopLeftRadius}`));
    expect(corners.length).toBeGreaterThan(4);
    expect(corners.filter((corner) => !corner.endsWith(': 0px'))).toEqual([]);
});

for (const motion of ['no-preference', 'reduce'] as const) {
    test(`a folded block opens ${motion === 'reduce' ? 'at once with reduced motion' : 'in 480ms'}`, async ({ browser }) => {
        const page = await browser.newPage({ reducedMotion: motion });
        await page.setContent(`<!doctype html><style>${whole}</style><details class="aparte-accordion__item"><summary class="aparte-accordion__header">More</summary><div class="aparte-accordion__panel" style="height:200px">What it hides <button type="button">Inside</button></div></details>`);
        test.skip(!(await page.evaluate(() => CSS.supports('selector(::details-content)') && CSS.supports('interpolate-size', 'allow-keywords'))), 'this browser opens it at once');
        const height = () => page.evaluate(() => document.querySelector('details')!.getBoundingClientRect().height);
        const folded = await height();
        const later = await page.evaluate(async () => {
            const details = document.querySelector('details')!;
            details.open = true;
            // A focus given in the same gesture lands.
            details.querySelector('button')!.focus();
            const focused = document.activeElement === details.querySelector('button');
            await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
            return { focused, height: details.getBoundingClientRect().height, length: getComputedStyle(details, '::details-content').transitionDuration };
        });
        expect(later.focused).toBe(true);
        if (motion === 'reduce') expect(later.height).toBeGreaterThan(folded + 150);
        else {
            expect(later.length).toMatch(/^0\.48s/);
            expect(later.height, 'on its way').toBeLessThan(folded + 150);
        }
        await expect.poll(height).toBeGreaterThan(folded + 150);
        await page.close();
    });
}
