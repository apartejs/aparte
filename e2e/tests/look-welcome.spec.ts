/**
 * What a chat with nothing in it shows: the app's welcome, given with `slot="empty-state"`. It is there
 * while the conversation is empty and at no other moment, with no rule of the app's.
 *
 * Runs on `vanilla-dist`, for the sheets as they are published; it draws its own pages. The four
 * wrappers have their own place for it, asked in their unit tests.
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
test.use({ viewport: { width: 900, height: 700 }, contextOptions: { reducedMotion: 'reduce' } });

const WELCOME = '<div slot="empty-state" class="aparte-empty aparte-empty--welcome"><h2 class="aparte-empty__title">What can I help with?</h2><p class="aparte-empty__text">Ask about an order.</p></div>';
const chat = async (page: Page, attributes = '', inside = WELCOME): Promise<void> => {
    await drawScene(page, js, whole, 'one');
    await page.evaluate(([attributes, inside]) => { document.body.innerHTML = `<div style="height:600px"><aparte-chat ${attributes}>${inside}</aparte-chat></div>`; }, [attributes, inside] as const);
    await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
};
const title = (page: Page) => page.locator('.aparte-empty__title');
type Thread = HTMLElement & { appendMessage(message: object): void; clearAll(): void };
const thread = (page: Page, act: (list: Thread) => void) => page.evaluate(`(${act.toString()})(document.querySelector('aparte-chat-viewport'))`);

test('the welcome leaves at the first message, and comes back when the conversation is cleared', async ({ page }) => {
    await chat(page);
    await expect(title(page)).toBeVisible();
    await expect(page.locator('aparte-composer')).toBeVisible();
    await thread(page, (list) => list.appendMessage({ id: 'u1', role: 'user', content: 'Hello' }));
    await expect(title(page)).toBeHidden();
    await thread(page, (list) => list.clearAll());
    await expect(title(page)).toBeVisible();
});

test('a conversation being loaded shows no welcome', async ({ page }) => {
    await chat(page);
    await thread(page, (list) => list.setAttribute('loading', ''));
    await expect(title(page)).toBeHidden();
    await thread(page, (list) => list.removeAttribute('loading'));
    await expect(title(page)).toBeVisible();
});

test('a `hidden` of the app\'s is never lifted', async ({ page }) => {
    await chat(page, '', WELCOME.replace('<div ', '<div hidden '));
    await expect(title(page)).toBeHidden();
});

test('it stands over the message box, and the two are in the middle with center-empty', async ({ page }) => {
    await chat(page, 'center-empty');
    const read = await page.evaluate(() => {
        const [chat, welcome, box] = ['aparte-chat', '.aparte-empty', '.aparte-composer-shell'].map((s) => document.querySelector(s)!.getBoundingClientRect());
        return { above: welcome!.top - chat!.top, under: chat!.bottom - box!.bottom, between: box!.top - welcome!.bottom };
    });
    expect(read.between).toBeGreaterThanOrEqual(0);
    expect(read.between).toBeLessThanOrEqual(24);
    expect(Math.abs(read.above - read.under)).toBeLessThanOrEqual(24);
});

test('a chat composed by hand shows it where the app put it', async ({ page }) => {
    await chat(page, '', `<aparte-chat-viewport></aparte-chat-viewport><aparte-composer>${WELCOME}<div class="aparte-composer-shell"><div class="aparte-composer-row"><aparte-composer-input></aparte-composer-input><aparte-composer-send></aparte-composer-send></div></div></aparte-composer>`);
    await expect(title(page)).toBeVisible();
    await thread(page, (list) => list.appendMessage({ id: 'u1', role: 'user', content: 'Hello' }));
    await expect(title(page)).toBeHidden();
});
