/**
 * The two layouts of the message box, `composer-layout`: `inline`, one line, and `stacked`, the text
 * over a row that starts with Attach and ends with Send. What the DOM says is what the screen shows,
 * so Tab goes the way the eye does.
 *
 * The bare element on its published sheet; `composer-layout.spec.ts` asks the same of each wrapper.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, test, type Page } from '@playwright/test';
import { coreInPage, drawScene } from '../tools/scenes.mjs';

const sheet = (kit: boolean) => readFileSync(fileURLToPath(new URL(kit ? '../../packages/plugins/kit/dist/index.css' : '../../packages/core/dist/index.css', import.meta.url)), 'utf8');
let js = '';
test.beforeAll(async () => { js = await coreInPage(); });
test.use({ contextOptions: { reducedMotion: 'reduce' } });

const BAR = '<aparte-composer-toolbar><button type="button" class="aparte-btn aparte-btn--ghost aparte-btn--sm" id="model">A model with a name</button></aparte-composer-toolbar>';
/** A chat of this width in this layout, with a bar of the app's or without one. */
const box = async (page: Page, layout: string | null, width: number, bar: boolean, kit = true): Promise<void> => {
    await page.setViewportSize({ width, height: 700 });
    await drawScene(page, js, sheet(kit), 'one', { kit });
    await page.evaluate(([layout, bar]) => {
        document.body.style.margin = '0';
        document.body.innerHTML = `<div style="height:600px"><aparte-chat attachments ${layout ? `composer-layout="${layout}"` : ''}></aparte-chat></div>`;
        if (bar) document.querySelector('aparte-composer-send')!.insertAdjacentHTML('beforebegin', bar);
    }, [layout, bar ? BAR : ''] as const);
    await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
};
const PARTS = { attach: 'aparte-composer-add-attachment button', text: '.aparte-ci-editor', bar: '#model', send: '.aparte-send-button' };
const read = (page: Page) => page.evaluate((parts) => {
    const shell = document.querySelector('.aparte-composer-shell')!.getBoundingClientRect();
    const boxes = Object.fromEntries(Object.entries(parts).flatMap(([name, selector]) => {
        const el = document.querySelector(selector);
        return el ? [[name, el.getBoundingClientRect().toJSON() as DOMRect]] : [];
    }));
    return { shell: shell.toJSON() as DOMRect, boxes, scrolls: document.documentElement.scrollWidth > document.documentElement.clientWidth };
}, PARTS);

for (const layout of ['inline', 'stacked'] as const) {
    for (const bar of [false, true]) {
        for (const width of [320, 375, 520, 760, 1100]) {
            test(`${layout}${bar ? ', with a bar' : ''}, at ${width}px: Tab reads it in order, nothing spills, and the text has room`, async ({ page }) => {
                await box(page, layout, width, bar);
                const { shell, boxes, scrolls } = await read(page);
                expect(scrolls).toBe(false);
                for (const [name, part] of Object.entries(boxes)) {
                    expect(part.left, `${name} is inside`).toBeGreaterThanOrEqual(shell.left - 0.5);
                    expect(part.right, `${name} is inside`).toBeLessThanOrEqual(shell.right + 0.5);
                }
                expect(boxes['text']!.width).toBeGreaterThanOrEqual(150);
                expect(shell.right - boxes['send']!.right, 'Send ends the box').toBeLessThanOrEqual(12);
                // The order Tab goes is the order the parts are read: a line, then the next.
                const stops = await page.evaluate((parts) => Object.entries(parts)
                    .flatMap(([name, selector]) => { const el = document.querySelector(selector); return el ? [{ name, el }] : []; })
                    .sort((a, b) => (a.el.compareDocumentPosition(b.el) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1)).map((one) => one.name), PARTS);
                const lines = (name: string) => { const r = boxes[name]!; return { top: r.top, bottom: r.bottom, left: r.left }; };
                const seen = [...stops].sort((a, b) => {
                    const [x, y] = [lines(a), lines(b)];
                    return x.bottom <= y.top + 4 ? -1 : y.bottom <= x.top + 4 ? 1 : x.left - y.left;
                });
                expect(stops).toEqual(seen);
                expect(stops[0]).toBe(layout === 'inline' ? 'attach' : 'text');
            });
        }
    }
}

for (const kit of [true, false]) {
    for (const width of [375, 390]) {
        test(`a question takes the whole box at ${width}px, ${kit ? 'with our kit' : 'with no kit'}, and gives it back`, async ({ page }) => {
            await box(page, 'inline', width, true, kit);
            const asked = await page.evaluate(async () => {
                const { requestUserInput } = (window as unknown as { A: { requestUserInput(request: object): Promise<unknown> } }).A;
                requestUserInput({ message: 'Which one?', target: document.querySelector('aparte-chat'), schema: { type: 'enum', options: [{ value: 'x', label: 'The first of the two', recommended: true }, { value: 'y', label: 'The other' }] } }).catch(() => {});
                await new Promise((done) => setTimeout(done, 60));
                const panel = document.querySelector('.aparte-elic-panel')!.getBoundingClientRect();
                const badge = document.querySelector('.aparte-elic-options :is(.aparte-tag, .aparte-n-badge)');
                return { panel: panel.width, shell: document.querySelector('.aparte-composer-shell')!.getBoundingClientRect().width, whole: !!badge && badge.scrollWidth <= badge.clientWidth,
                    model: document.querySelector('#model')!.getBoundingClientRect().width };
            });
            expect(asked.model, 'what is beside it steps aside').toBe(0);
            expect(asked.panel).toBeGreaterThanOrEqual(asked.shell - 34);
            expect(asked.whole, '"Recommended" is not cut').toBe(true);
            await page.keyboard.press('Escape');
            await expect(page.locator('#model')).toBeVisible();
        });
    }
}

test('changing the layout keeps what was typed, the files and the focus', async ({ page }) => {
    await box(page, 'inline', 760, true);
    await page.locator('.aparte-ci-editor').click();
    await page.keyboard.type('Two words');
    const after = await page.evaluate(async () => {
        const chat = document.querySelector('aparte-chat')!;
        (chat.querySelector('aparte-composer') as unknown as { addAttachments(files: File[]): void }).addAttachments([new File(['x'], 'a.txt', { type: 'text/plain' })]);
        chat.setAttribute('composer-layout', 'stacked');
        await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
        return { text: document.querySelector('.aparte-ci-editor')!.textContent, files: document.querySelectorAll('aparte-composer-attachments .aparte-thumb').length, focus: document.activeElement?.className, inRow: !!document.querySelector('.aparte-composer-row > aparte-composer-input') };
    });
    expect(after).toEqual({ text: 'Two words', files: 1, focus: 'aparte-ci-editor', inRow: false });
    await page.keyboard.type(' more');
    await expect(page.locator('.aparte-ci-editor')).toHaveText('Two words more');
});
