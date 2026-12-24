/**
 * A skin, `data-aparte-skin="…"`, has its place in the cascade. The sheet of these tests is one of
 * six values, light alone, as an app would write it; the page is blank, under the published sheet
 * of `@aparte/kit`. Runs on `vanilla-dist` for that sheet, whatever the example on it.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, test, type Page } from '@playwright/test';

// Read when a test runs: the list of the tests is asked for where nothing is built.
let sheet = '';
test.beforeAll(() => { sheet = readFileSync(fileURLToPath(new URL('../../packages/plugins/kit/dist/index.css', import.meta.url)), 'utf8'); });
/** `<html data-aparte-skin="paper">`, or any box. */
const PAPER = `
  [data-aparte-skin="paper"] {
    --aparte-bg: rgb(250, 250, 240);
    --aparte-surface-1: rgb(255, 255, 255);
    --aparte-surface-2: rgb(240, 240, 230);
    --aparte-text: rgb(20, 20, 20);
    --aparte-border: rgb(200, 200, 190);
    --aparte-primary: rgb(30, 90, 160);
  }
`;

test.use({ colorScheme: 'dark' });

async function show(page: Page, body: string, { html = '', app = '' } = {}): Promise<void> {
    await page.setContent(`<!doctype html><html ${html}><head>${[sheet, PAPER, app].map((css) => `<style>${css}</style>`).join('')}</head><body>${body}</body></html>`);
}
/** What a variable is worth there, as a colour the browser drew. */
const colour = (page: Page, selector: string, name: string): Promise<string> => page.evaluate(([where, variable]) => {
    const probe = document.querySelector(where!)!.appendChild(document.createElement('i'));
    probe.style.backgroundColor = `var(${variable})`;
    const drawn = getComputedStyle(probe).backgroundColor;
    probe.remove();
    return drawn;
}, [selector, name]);
/** Red, green and blue of a drawn colour, from 0 to 255. */
const channels = (drawn: string): number[] => (drawn.match(/[\d.]+/g) ?? []).slice(0, 3).map((n) => Number(n) * (/^color/.test(drawn) ? 255 : 1));

/** How far apart two colours are to the eye, as WCAG counts it. */
const contrast = (one: string, other: string): number => {
    const light = (drawn: string): number => {
        const [r, g, b] = channels(drawn).map((c) => c / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
        return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
    };
    const [low, high] = [light(one), light(other)].sort((a, b) => a - b);
    return (high! + 0.05) / (low! + 0.05);
};

test('a light-only skin with the light theme beside it is read on a dark machine, inks included', async ({ page }) => {
    await show(page, '<aparte-chat></aparte-chat>', { html: 'data-aparte-skin="paper" data-aparte-theme="light"' });
    const ground = await colour(page, 'aparte-chat', '--aparte-surface-1');
    expect(ground).toBe('rgb(255, 255, 255)');
    for (const ink of ['--aparte-link-color', '--aparte-success-ink', '--aparte-error-ink', '--aparte-secondary-ink', '--aparte-text-muted']) {
        const drawn = await page.evaluate((name) => {
            const probe = document.querySelector('aparte-chat')!.appendChild(document.createElement('canvas'));
            probe.style.color = `var(${name})`;
            const pen = probe.getContext('2d')!;
            pen.fillStyle = getComputedStyle(probe).color;
            pen.fillRect(0, 0, 1, 1);
            const [r, g, b] = pen.getImageData(0, 0, 1, 1).data;
            probe.remove();
            return `rgb(${r}, ${g}, ${b})`;
        }, ink);
        expect(contrast(drawn, ground), `${ink} on the surface`).toBeGreaterThan(4.5);
    }
});

test("a skin's own colours win over the machine's dark ones", async ({ page }) => {
    await show(page, '<aparte-chat></aparte-chat>', { html: 'data-aparte-skin="paper"' });
    expect(await colour(page, 'aparte-chat', '--aparte-bg')).toBe('rgb(250, 250, 240)');
    expect(await colour(page, 'aparte-chat', '--aparte-text')).toBe('rgb(20, 20, 20)');
    // What it leaves out follows the machine, the inks too: a skin that is light alone says so with
    // the theme beside it.
    const left = await colour(page, 'aparte-chat', '--aparte-error-bg');
    await show(page, '<aparte-chat></aparte-chat>', { html: 'data-aparte-skin="paper" data-aparte-theme="light"' });
    expect(await colour(page, 'aparte-chat', '--aparte-error-bg')).not.toBe(left);
    expect(await colour(page, 'aparte-chat', '--aparte-bg')).toBe('rgb(250, 250, 240)');
});

test('a skin on a box recomputes the derived colours inside it', async ({ page }) => {
    await show(page, '<div class="box" data-aparte-skin="paper"><p></p></div><div class="other"><p></p></div>');
    // Worked out from the surface and the text: light in the box, dark beside it.
    expect(Math.min(...channels(await colour(page, '.box p', '--aparte-surface-3')))).toBeGreaterThan(180);
    expect(Math.max(...channels(await colour(page, '.other p', '--aparte-surface-3')))).toBeLessThan(90);
    // And a value of the kit's own sheet, worked out from the text.
    expect(await colour(page, '.box p', '--aparte-tooltip-bg')).toBe('rgb(20, 20, 20)');
});

test("a rule of the app's on the chat beats the skin", async ({ page }) => {
    await show(page, '<aparte-chat></aparte-chat>', { html: 'data-aparte-skin="paper"', app: 'aparte-chat { --aparte-primary: rgb(1, 2, 3); --aparte-surface-3: rgb(4, 5, 6); }' });
    expect(await colour(page, 'aparte-chat', '--aparte-primary')).toBe('rgb(1, 2, 3)');
    expect(await colour(page, 'aparte-chat', '--aparte-surface-3')).toBe('rgb(4, 5, 6)');
});
