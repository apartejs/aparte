/**
 * The message box: one piece, everything on two edges, and a file that says its name.
 * Its two layouts are `composer-composition.spec.ts`.
 *
 * Runs on `vanilla-dist`, for the sheets as they are published; it draws its own pages.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, test, type Page } from '@playwright/test';
import { coreInPage, drawScene } from '../tools/scenes.mjs';

const sheet = (kit: boolean) => readFileSync(fileURLToPath(new URL(kit ? '../../packages/plugins/kit/dist/index.css' : '../../packages/core/dist/index.css', import.meta.url)), 'utf8');
let js = '';
test.beforeAll(async () => { js = await coreInPage(); });
test.use({ viewport: { width: 900, height: 700 }, contextOptions: { reducedMotion: 'reduce' } });

const BAR = '<aparte-composer-toolbar><span id="bar">Large</span></aparte-composer-toolbar>';
const box = async (page: Page, options: { layout?: string; bar?: boolean; files?: boolean; kit?: boolean } = {}): Promise<void> => {
    const kit = options.kit ?? true;
    await drawScene(page, js, sheet(kit), 'one', { kit });
    await page.evaluate(([layout, bar, files]) => {
        document.body.innerHTML = `<div style="height:600px"><aparte-chat attachments composer-layout="${layout}"></aparte-chat></div>`;
        if (bar) document.querySelector('aparte-composer-send')!.insertAdjacentHTML('beforebegin', bar);
        if (files) (document.querySelector('aparte-composer') as unknown as { addAttachments(files: File[]): void }).addAttachments([new File(['x'], 'report.pdf', { type: 'application/pdf' })]);
    }, [options.layout ?? 'inline', options.bar ? BAR : '', options.files ?? false] as const);
    await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
};
const measures = (page: Page) => page.evaluate(() => {
    const shell = document.querySelector('.aparte-composer-shell')!.getBoundingClientRect();
    const editor = document.querySelector('.aparte-ci-editor')!;
    const text = editor.getBoundingClientRect().left + parseFloat(getComputedStyle(editor).paddingLeft) - shell.left;
    const mark = document.querySelector('aparte-composer-add-attachment svg')!.getBoundingClientRect().left - shell.left;
    const send = document.querySelector('.aparte-send-box button')!.getBoundingClientRect();
    const inner = [...document.querySelectorAll('.aparte-composer-shell > *, .aparte-composer-row > *')].map((el) => getComputedStyle(el));
    return { height: shell.height, text, mark, end: shell.right - send.right, under: shell.bottom - send.bottom, lines: inner.filter((s) => parseFloat(s.borderTopWidth) + parseFloat(s.borderBottomWidth) > 0).length };
});

for (const kit of [true, false]) {
    test.describe(kit ? 'with our kit' : 'with no kit', () => {
        test('one line: Attach, the text, Send, and 52px at most', async ({ page }) => {
            await box(page, { kit });
            const read = await measures(page);
            expect(read.height).toBeLessThanOrEqual(kit ? 52 : 56);
            expect(read.end).toBeLessThanOrEqual(9.5);
            expect(read.under).toBeLessThanOrEqual(9.5);
            expect(read.lines, 'no line is drawn inside the box').toBe(0);
        });

        test('the text over its row: both start on one edge, and Send ends the row', async ({ page }) => {
            await box(page, { layout: 'stacked', bar: true, kit });
            const read = await measures(page);
            expect(read.height).toBeLessThanOrEqual(kit ? 98 : 102);
            if (kit) expect(Math.abs(read.text - read.mark), 'the first letter is over the first mark').toBeLessThanOrEqual(1.5);
            expect(read.end).toBeLessThanOrEqual(9.5);
            expect(read.lines).toBe(0);
        });
    });
}

test('a file says its name, with no pointer on it, and starts with the text', async ({ page }) => {
    await box(page, { layout: 'stacked', files: true });
    const read = await page.evaluate(() => {
        const chip = document.querySelector('.aparte-thumb--file')!;
        const name = chip.querySelector('.aparte-thumb__name')!;
        const editor = document.querySelector('.aparte-ci-editor')!;
        return { height: chip.getBoundingClientRect().height, name: name.textContent, shown: getComputedStyle(name).opacity, whole: name.scrollWidth <= name.clientWidth,
            start: chip.getBoundingClientRect().left - (editor.getBoundingClientRect().left + parseFloat(getComputedStyle(editor).paddingLeft)), remove: chip.querySelector('.aparte-thumb__remove')!.getBoundingClientRect().width };
    });
    expect(read).toMatchObject({ height: 44, name: 'report.pdf', shown: '1', whole: true, remove: 24 });
    expect(Math.abs(read.start)).toBeLessThanOrEqual(1);
});

for (const scheme of ['light', 'dark'] as const) {
    test(`the box says it has the focus, by an edge that reaches 3 to 1, in ${scheme}`, async ({ page }) => {
        await page.emulateMedia({ colorScheme: scheme });
        await box(page);
        await page.locator('.aparte-ci-editor').click();
        const ratio = await page.evaluate(() => {
            const ink = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!;
            const luminance = (color: string) => {
                ink.clearRect(0, 0, 1, 1);
                ink.fillStyle = color;
                ink.fillRect(0, 0, 1, 1);
                const [r, g, b] = [...ink.getImageData(0, 0, 1, 1).data].slice(0, 3).map((v) => v / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
                return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
            };
            const shell = getComputedStyle(document.querySelector('.aparte-composer-shell')!);
            const [low, high] = [luminance(shell.borderTopColor), luminance(getComputedStyle(document.body).backgroundColor === 'rgba(0, 0, 0, 0)' ? shell.backgroundColor : getComputedStyle(document.body).backgroundColor)].sort((a, b) => a - b);
            return (high! + 0.05) / (low! + 0.05);
        });
        expect(ratio).toBeGreaterThanOrEqual(3);
    });
}

test('in forced colours the box keeps its edge', async ({ page }) => {
    await page.emulateMedia({ forcedColors: 'active' });
    await box(page);
    expect(await page.evaluate(() => { const s = getComputedStyle(document.querySelector('.aparte-composer-shell')!); return [s.borderTopStyle, s.borderTopWidth]; })).toEqual(['solid', '1px']);
});
