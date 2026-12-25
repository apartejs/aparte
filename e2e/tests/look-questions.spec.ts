/**
 * What is asked in place of the message box: an approval, a question. One edge, one drawing for an
 * answer whatever their number, and an argument written for a person.
 *
 * Runs on `vanilla-dist`, for the sheets as they are published; it draws its own pages.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, test, type Page } from '@playwright/test';
import { coreInPage, drawScene } from '../tools/scenes.mjs';

// Read when a test runs: the list of the tests is asked for where nothing is built.
let whole = '';
test.beforeAll(() => { whole = readFileSync(fileURLToPath(new URL('../../packages/plugins/kit/dist/index.css', import.meta.url)), 'utf8'); });
let js = '';
test.beforeAll(async () => { js = await coreInPage(); });
test.use({ viewport: { width: 900, height: 800 }, contextOptions: { reducedMotion: 'reduce' } });

const ask = async (page: Page, request: object): Promise<void> => {
    await drawScene(page, js, whole, 'one');
    await page.evaluate(async (given) => {
        document.body.innerHTML = '<div style="height:700px"><aparte-chat></aparte-chat></div>';
        const { requestUserInput } = (window as unknown as { A: { requestUserInput(request: object): Promise<unknown> } }).A;
        requestUserInput({ ...given, target: document.querySelector('aparte-chat') }).catch(() => {});
        await new Promise((done) => setTimeout(done, 60));
    }, request);
    await expect(page.locator('.aparte-elic-panel')).toBeVisible();
};
const YES = { value: 'allow', label: 'Allow', tone: 'affirm' };
const NO = { value: 'deny', label: 'Deny', tone: 'deny' };
const approval = (options: object[], more: object = {}) => ({ kind: 'approval', message: 'Allow run_command?', options, ...more });
/** Where the parts of the panel start, from its own edge: words, or the frame they are in. */
const starts = (page: Page, selectors: string[]) => page.evaluate((given) => {
    const panel = document.querySelector('.aparte-elic-panel')!.getBoundingClientRect().left;
    return given.map((selector) => Math.round((document.querySelector(selector)!.getBoundingClientRect().left - panel) * 10) / 10);
}, selectors);

test('the question, what it is about and the answers start on one edge', async ({ page }) => {
    await ask(page, approval([YES, NO], { details: '{}', detailLines: [{ value: 'pnpm test', code: true }, { name: 'timeout', value: '60' }] }));
    const edge = await starts(page, ['.aparte-elic-message', '.aparte-approval-args', '.aparte-approval-option', '.aparte-approval-instruction']);
    expect(new Set(edge).size, String(edge)).toBe(1);
    await ask(page, { message: 'Which ones?', schema: { type: 'enum', multiple: true, options: [{ value: 'x', label: 'One' }, { value: 'y', label: 'Two' }] } });
    const ticks = await starts(page, ['.aparte-elic-message', '.aparte-elic-control']);
    expect(Math.abs(ticks[0]! - ticks[1]!), 'the boxes to tick stand under the question').toBeLessThanOrEqual(1);
});

test('two answers and three are drawn alike', async ({ page }) => {
    const drawn = () => page.evaluate(() => [...document.querySelectorAll('.aparte-approval-option')].map((el) => {
        const box = getComputedStyle(el);
        const words = document.createRange();
        words.selectNodeContents(el.querySelector('.aparte-elic-option-title')!);
        return `${box.borderTopWidth} ${box.borderTopColor} ${box.height} ${Math.round(words.getBoundingClientRect().left - el.getBoundingClientRect().left)}`;
    }));
    await ask(page, approval([YES, NO]));
    const two = await drawn();
    const side = await page.evaluate(() => new Set([...document.querySelectorAll('.aparte-approval-option')].map((el) => Math.round(el.getBoundingClientRect().top))).size);
    await ask(page, approval([YES, { value: 'always', label: 'Allow in this conversation', tone: 'affirm' }, NO]));
    const three = await drawn();
    expect(new Set([...two, ...three]).size, [...two, ...three].join('\n')).toBe(1);
    expect(side, 'two short ones stand side by side').toBe(1);
});

test('no answer has a colour of its own', async ({ page }) => {
    await ask(page, approval([YES, NO]));
    const [yes, no] = await page.evaluate(() => [...document.querySelectorAll('.aparte-approval-option')].map((el) => { const s = getComputedStyle(el); return [s.color, s.backgroundColor, s.borderTopColor, s.fontWeight].join(' '); }));
    expect(yes).toBe(no);
});

test('what will run is code, what it is given is text', async ({ page }) => {
    await ask(page, approval([YES, NO], { details: '{}', detailLines: [{ value: 'pnpm test', code: true }, { name: 'timeout', value: '60' }] }));
    const faces = await page.evaluate(() => {
        const face = (selector: string) => getComputedStyle(document.querySelector(selector)!).fontFamily;
        const ink = (selector: string) => getComputedStyle(document.querySelector(selector)!).color;
        const of = (name: string) => { const el = document.body.appendChild(document.createElement('i')); el.style.fontFamily = `var(${name})`; const read = getComputedStyle(el).fontFamily; el.remove(); return read; };
        return { command: face('.aparte-approval-args > code'), value: face('.aparte-approval-fields dd'), code: of('--aparte-code-font-family'), text: of('--aparte-font-family'), name: ink('.aparte-approval-fields dt'), said: ink('.aparte-approval-fields dd') };
    });
    expect(faces.command).toBe(faces.code);
    expect(faces.value).toBe(faces.text);
    expect(faces.name, 'the name is quieter than its value').not.toBe(faces.said);
});

test('at 320px, two steps of a form are whole', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 700 });
    await ask(page, { message: 'Two questions', schema: { type: 'object', properties: { a: { type: 'string', title: 'Region' }, b: { type: 'string', title: 'Budget' } }, required: ['a', 'b'] } });
    const cut = await page.evaluate(() => [...document.querySelectorAll('.aparte-elic-steps [role="tab"], .aparte-elic-steps .aparte-tabs__tab')].map((el) => {
        const r = el.getBoundingClientRect(), row = document.querySelector('.aparte-elic-steps')!.getBoundingClientRect();
        return r.width > 0 && r.right <= row.right + 0.5 && el.scrollWidth <= el.clientWidth + 1;
    }));
    expect(cut).toEqual([true, true]);
});

test.describe('under a finger', () => {
    test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 800 } });
    test('an answer is 44px high', async ({ page }) => {
        for (const request of [approval([YES, NO]), { message: 'Which one?', schema: { type: 'enum', options: [{ value: 'x', label: 'One' }, { value: 'y', label: 'Two' }] } }, { message: 'Which ones?', schema: { type: 'enum', multiple: true, options: [{ value: 'x', label: 'One' }] } }]) {
            await ask(page, request);
            const heights = await page.evaluate(() => [...document.querySelectorAll('.aparte-approval-option, .aparte-elic-option')].map((el) => el.getBoundingClientRect().height));
            expect(heights.length).toBeGreaterThan(0);
            // WebKit lays out in 64ths of a pixel.
            for (const height of heights) expect(height).toBeGreaterThan(43.9);
        }
    });
    test('its number and its first line keep one centre', async ({ page }) => {
        await ask(page, approval([YES, NO]));
        const apart = await page.evaluate(() => [...document.querySelectorAll('.aparte-approval-option')].map((el) => {
            // The number is drawn by the sheet, at the start of the row's own room.
            const row = getComputedStyle(el), number = getComputedStyle(el, '::before');
            const title = el.querySelector('.aparte-elic-option-title')!.getBoundingClientRect();
            const first = el.getBoundingClientRect().top + parseFloat(row.borderTopWidth) + parseFloat(row.paddingTop) + parseFloat(number.height) / 2;
            return Math.abs(first - (title.top + title.height / 2));
        }));
        expect(apart.length).toBe(2);
        for (const gap of apart) expect(gap).toBeLessThanOrEqual(1);
    });
});
