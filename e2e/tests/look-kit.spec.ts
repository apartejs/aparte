/**
 * The rest of the kit: what is open or chosen is said the same way everywhere, a card that is
 * one link has one hover and one focus, and a toast leaves the message box free.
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
test.use({ viewport: { width: 1440, height: 800 }, contextOptions: { reducedMotion: 'reduce' } });

const draw = async (page: Page, html: string, css = ''): Promise<void> => {
    await drawScene(page, js, whole + css, 'one');
    await page.evaluate((given) => { document.body.style.margin = '0'; document.body.innerHTML = given; }, html);
    await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
};
const look = (page: Page, selector: string) => page.evaluate((given) => {
    const css = getComputedStyle(document.querySelector(given)!);
    return { ground: css.backgroundColor, ink: css.color, edge: css.borderTopColor, shadow: css.boxShadow, ring: `${css.outlineStyle} ${css.outlineWidth} ${css.outlineOffset}`, line: css.textDecorationLine };
}, selector);

test('the button of the open page shows it, alone or in a group', async ({ page }) => {
    const pair = (more = '') => `<a class="aparte-btn ${more}" href="#a" aria-current="page">Trips</a><a class="aparte-btn ${more}" href="#b" aria-current="false">Saved</a>`;
    await draw(page, `<nav id="ghost">${pair('aparte-btn--ghost')}</nav><nav id="outline">${pair('aparte-btn--outline')}</nav><nav id="group" class="aparte-btn-group">${pair()}</nav>
        <nav id="none" class="aparte-btn-group"><a class="aparte-btn" href="#b" aria-current="false">Saved</a></nav>`);
    for (const nav of ['#ghost', '#outline', '#group']) {
        const open = await look(page, `${nav} [aria-current="page"]`), other = await look(page, `${nav} [aria-current="false"]`);
        expect(open.ground, nav).not.toBe(other.ground);
        expect(open.ground, nav).not.toBe('rgba(0, 0, 0, 0)');
    }
    // `aria-current="false"` is a page that is not the open one: no track for a choice nobody made.
    expect((await look(page, '#none')).ground).toBe('rgba(0, 0, 0, 0)');
});

test('a card that is a link has one hover and one focus', async ({ page }) => {
    const inside = '<div class="aparte-card__header">Lisbon</div><div class="aparte-card__body">Three days.</div>';
    await draw(page, `<div style="padding:40px;display:grid;gap:20px;width:300px"><button id="before" class="aparte-btn">First</button>
        <a id="link" class="aparte-card" href="#a">${inside}</a><button id="button" class="aparte-card">${inside}</button><div id="plain" class="aparte-card">${inside}</div></div>`);
    const read: Record<string, Record<string, Awaited<ReturnType<typeof look>>>> = {};
    for (const id of ['#link', '#button']) {
        await page.mouse.move(0, 0);
        const rest = await look(page, id);
        expect(rest.line, id).toBe('none');
        await page.locator(id).hover();
        await page.waitForTimeout(400);
        const hover = await look(page, id);
        expect(hover.edge, id).not.toBe(rest.edge);
        read[id] = { rest, hover };
    }
    expect(read['#link']!.hover!.edge).toBe(read['#button']!.hover!.edge);
    expect(read['#link']!.rest!.ink).toBe((await look(page, '#plain')).ink);
    await page.mouse.move(0, 0);
    // The keyboard is the last thing used; Safari's own Tab passes over a link, so each is focused by name.
    await page.locator('#before').press('Shift');
    const rings: string[] = [];
    for (const id of ['#link', '#button']) {
        await page.locator(id).focus();
        rings.push((await look(page, id)).ring);
    }
    expect(rings).toEqual(['solid 2px 2px', 'solid 2px 2px']);
});

test('a zone that scrolls draws its focus inside, where nothing cuts it', async ({ page }) => {
    await draw(page, `<button id="before">First</button><div class="aparte-app-shell"><div class="aparte-app-shell__main" style="overflow:hidden">
        <div id="log" role="log" tabindex="0" aria-label="Output" style="overflow:auto;height:80px"><pre>one\ntwo\nthree\nfour\nfive\nsix</pre></div></div></div>`);
    await page.locator('#before').focus();
    await page.keyboard.press('Tab');
    expect((await look(page, '#log')).ring).toBe('solid 2px -2px');
});

for (const [width, height] of [[375, 700], [1440, 800]] as const) {
    test(`a toast clears the message box, at ${width}`, async ({ page }) => {
        await page.setViewportSize({ width, height });
        await draw(page, '<div style="height:100vh"><aparte-chat></aparte-chat></div>');
        const read = await page.evaluate(async () => {
            const { showToast } = (window as unknown as { A: typeof import('@aparte/core') }).A;
            // A message on the page, so the box is at the bottom.
            (document.querySelector('aparte-chat-viewport') as unknown as { appendMessage(message: object): void }).appendMessage({ id: 'r', role: 'assistant', content: 'Hello' });
            showToast('Saved.', { timeout: 0 });
            showToast('A reply is still running: move the conversation once it is done.', { timeout: 0, tone: 'warning' });
            await new Promise((done) => setTimeout(done, 200));
            const toasts = [...document.querySelectorAll('.aparte-toasts > .aparte-alert')].map((el) => el.getBoundingClientRect());
            const box = document.querySelector('.aparte-composer-shell')!.getBoundingClientRect();
            return { count: toasts.length, last: Math.max(...toasts.map((r) => r.bottom)), first: Math.min(...toasts.map((r) => r.top)), box: box.top, right: Math.max(...toasts.map((r) => r.right)) };
        });
        expect(read.count).toBe(2);
        expect(read.last).toBeLessThanOrEqual(read.box);
        expect(read.first).toBeGreaterThanOrEqual(0);
        expect(read.right).toBeLessThanOrEqual(width);
    });
}

// With a second line under it, an option wrapped its parts: the check went under a name as wide as the list, on its letters.
test('a long name in a list leaves its check a place beside it, with a second line or none', async ({ page }) => {
    await draw(page, '<div id="host" style="padding:20px"></div>');
    const over = await page.evaluate(async () => {
        const read: Record<string, number> = {};
        const line = '<span class="aparte-option__meta">3 MB, 2.1 GB of video memory</span>', dashes = 'gemma-4-26B-A4B-it-Q4_K_M', none = 'Qwen3_30B_A3B_Instruct_2507_Q4';
        for (const [name, text, meta] of [['alone', dashes, ''], ['two lines', dashes, line], ['nothing to break at, alone', none, ''], ['nothing to break at, two lines', none, line]] as const) {
            const option = document.createElement('aparte-option');
            option.setAttribute('value', 'x');
            option.innerHTML = text + meta;
            document.querySelector('#host')!.replaceChildren(option);
            option.setAttribute('selected', '');
            Object.assign(option.style, { boxSizing: 'border-box', inlineSize: 'max-content' });
            await new Promise((done) => requestAnimationFrame(done));
            const words = document.createRange();
            words.selectNode([...option.childNodes].find((node) => node.nodeType === 3)!);
            const css = getComputedStyle(option), mark = getComputedStyle(option, '::after');
            option.style.inlineSize = `${words.getBoundingClientRect().width + parseFloat(css.paddingLeft) + parseFloat(css.paddingRight) + 4}px`;
            await new Promise((done) => requestAnimationFrame(done));
            const free = option.getBoundingClientRect().right - parseFloat(css.paddingRight) - parseFloat(mark.width) - parseFloat(mark.marginRight);
            read[name] = Math.max(0, words.getBoundingClientRect().right - free);
        }
        return read;
    });
    expect(over).toEqual({ alone: 0, 'two lines': 0, 'nothing to break at, alone': 0, 'nothing to break at, two lines': 0 });
});

test('a toast can go at the top of a chat, and on a page with no message box stays in its corner', async ({ page }) => {
    await draw(page, '<div style="display:grid;grid-template-rows:60px 1fr;height:100vh"><header>A bar</header><div id="chat" style="margin-inline-end:300px">a chat</div></div>');
    const read = await page.evaluate(async () => {
        const { showToast } = (window as unknown as { A: typeof import('@aparte/core') }).A;
        const chat = document.querySelector('#chat')!;
        const top = showToast('Trip saved.', { timeout: 0, corner: 'top', target: chat }).element, bottom = showToast('Kept.', { timeout: 0 }).element;
        await new Promise((done) => setTimeout(done, 200));
        return { top: top.getBoundingClientRect().toJSON() as DOMRect, bottom: bottom.getBoundingClientRect().toJSON() as DOMRect, chat: chat.getBoundingClientRect().toJSON() as DOMRect };
    });
    expect(read.top.top).toBeGreaterThanOrEqual(read.chat.top);
    expect(read.top.top - read.chat.top).toBeLessThan(32);
    expect(read.top.right).toBeLessThanOrEqual(read.chat.right);
    expect(800 - read.bottom.bottom).toBeLessThan(32);
});
