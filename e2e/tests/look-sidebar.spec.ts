/**
 * Around the chat: the list, the shell, the panes, the launcher and the gauge. One edge down the
 * sidebar, and a page that needs no rule of its own to hold a chat.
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
test.use({ viewport: { width: 1200, height: 800 }, contextOptions: { reducedMotion: 'reduce' } });

const draw = async (page: Page, html: string, css = ''): Promise<void> => {
    await drawScene(page, js, whole + css, 'one');
    await page.evaluate((given) => { document.body.style.margin = '0'; document.body.innerHTML = given; }, html);
    await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
};
const box = (page: Page, selector: string) => page.evaluate((given) => document.querySelector(given)!.getBoundingClientRect().toJSON() as DOMRect, selector);

test('the mark, the search, the dates, the conversations and the foot start on one edge', async ({ page }) => {
    await draw(page, `<div style="height:700px"><div class="aparte-app-shell"><aparte-sidebar><div class="aparte-sidebar__header"><span class="aparte-sidebar__brand">Mark</span></div>
        <div class="aparte-sidebar__search aparte-field-group"><input class="aparte-field" placeholder="Search"></div>
        <div class="aparte-sidebar__body"><aparte-conversation-list></aparte-conversation-list></div><div class="aparte-sidebar__footer">Maya</div></aparte-sidebar>
        <header class="aparte-app-header"><span class="aparte-app-header__title">Title</span></header><div class="aparte-app-shell__main"></div></div></div>`);
    const read = await page.evaluate(async () => {
        const list = document.querySelector('aparte-conversation-list') as unknown as { conversations: object[]; activeId: string };
        list.conversations = [{ id: 'a', title: 'Orders', messages: [], createdAt: Date.now(), updatedAt: Date.now() }, { id: 'b', title: 'Recipes', messages: [], createdAt: Date.now(), updatedAt: Date.now() }];
        await new Promise((done) => setTimeout(done, 60));
        const words = (selector: string) => { const range = document.createRange(); range.selectNodeContents(document.querySelector(selector)!); return Math.round(range.getBoundingClientRect().left * 2) / 2; };
        const header = document.querySelector('.aparte-app-header')!.getBoundingClientRect(), side = document.querySelector('.aparte-sidebar__header')!.getBoundingClientRect();
        // The search starts with its mark, which is drawn: its frame plus where the sheet puts it.
        const search = document.querySelector('.aparte-sidebar__search')!, frame = getComputedStyle(search), mark = getComputedStyle(search, '::before');
        return { edges: [words('.aparte-sidebar__brand'), words('.aparte-conv-group__label'), words('.aparte-conv-item__title'), words('.aparte-sidebar__footer'),
            search.getBoundingClientRect().left + parseFloat(frame.borderLeftWidth) + parseFloat(mark.marginLeft)], bars: [header.bottom, side.bottom] };
    });
    for (const edge of read.edges) expect(Math.abs(edge - read.edges[0]!), String(read.edges)).toBeLessThanOrEqual(1);
    expect(Math.abs(read.bars[0]! - read.bars[1]!), 'the two headers end on one line').toBeLessThanOrEqual(1);
});

test('the open conversation stays the open one under the pointer', async ({ page }) => {
    await draw(page, '<div style="width:260px"><aparte-conversation-list></aparte-conversation-list></div>');
    const ground = async () => page.evaluate(() => getComputedStyle(document.querySelector('.aparte-conv-item--active')!).backgroundColor);
    await page.evaluate(async () => {
        const list = document.querySelector('aparte-conversation-list') as unknown as { conversations: object[]; activeId: string; setAttribute(n: string, v: string): void };
        list.conversations = [{ id: 'a', title: 'Orders', messages: [], createdAt: 1, updatedAt: 1 }];
        list.setAttribute('active-id', 'a');
        await new Promise((done) => setTimeout(done, 60));
    });
    const rest = await ground();
    await page.locator('.aparte-conv-item--active').hover();
    expect(await ground()).toBe(rest);
});

// A list clips what stands beside its rows, and only our sidebar leaves room there: both parentheses were cut anywhere else.
for (const [where, open, close] of [
    ['a column of the app', '<div style="width:260px">', '</div>'],
    ['a sidebar of the app that scrolls', '<nav class="aparte-sidebar" style="width:260px"><div style="overflow:hidden auto">', '</div></nav>'],
    ['our sidebar', '<div style="height:500px"><div class="aparte-app-shell"><aparte-sidebar><div class="aparte-sidebar__body">', '</div></aparte-sidebar><div class="aparte-app-shell__main"></div></div></div>'],
] as const) {
    test(`the parentheses of the open conversation are whole in ${where}`, async ({ page }) => {
        await draw(page, `${open}<aparte-conversation-list></aparte-conversation-list>${close}`);
        const cut = await page.evaluate(async () => {
            const list = document.querySelector('aparte-conversation-list') as unknown as { conversations: object[] } & Element;
            list.conversations = [{ id: 'a', title: 'Orders', messages: [], createdAt: 1, updatedAt: 1 }];
            list.setAttribute('active-id', 'a');
            await new Promise((done) => setTimeout(done, 60));
            const row = document.querySelector('.aparte-conv-item--active')!, at = row.getBoundingClientRect();
            const left = at.left + parseFloat(getComputedStyle(row, '::before').insetInlineStart);
            const right = at.right - parseFloat(getComputedStyle(row, '::after').insetInlineEnd);
            const past: string[] = [];
            for (let box = row.parentElement; box && box !== document.body; box = box.parentElement) {
                if (getComputedStyle(box).overflowX === 'visible') continue;
                const edge = box.getBoundingClientRect();
                if (left < edge.left || right > edge.right) past.push(`${box.className || box.localName}: ${edge.left - left}px and ${right - edge.right}px`);
            }
            return past;
        });
        expect(cut).toEqual([]);
    });
}

for (const [name, chat] of [['the element', '<aparte-chat></aparte-chat>'], ['a wrapper\'s root', '<div class="aparte-chat-container" data-aparte-chat>a chat</div>']] as const) {
    test(`${name} under a bar takes the rest, and the bar keeps its height`, async ({ page }) => {
        await draw(page, `<div style="height:600px;display:flex;flex-direction:column"><header id="bar" style="height:60px">A bar</header>${chat}</div>`);
        expect((await box(page, '#bar')).height).toBeCloseTo(60, 0);
        const rest = await box(page, '[data-aparte-chat]');
        expect(rest.height).toBeCloseTo(540, 0);
        expect(rest.bottom).toBeCloseTo(600, 0);
    });
}

test('a chat in a launcher writes at 14px, and a size set on the chat wins', async ({ page }) => {
    const launcher = (more = '') => `<aparte-launcher open label="Help"><aparte-chat ${more}></aparte-chat></aparte-launcher>`;
    const size = () => page.evaluate(() => {
        (document.querySelector('aparte-chat-viewport') as unknown as { appendMessage(message: object): void }).appendMessage({ id: 'r', role: 'assistant', content: 'Hello' });
        return getComputedStyle(document.querySelector('.aparte-content')!).fontSize;
    });
    await draw(page, launcher());
    expect(parseFloat(await size())).toBeCloseTo(14, 0);
    await draw(page, launcher('class="mine"'), '.mine{--aparte-content-font-size:17px}');
    expect(await size()).toBe('17px');
});

test('a launcher in a positioned box stays inside it, and its button keeps its size', async ({ page }) => {
    await draw(page, '<div id="frame" style="position:relative;height:460px;width:700px"><aparte-launcher style="position:absolute" label="Help"><aparte-chat></aparte-chat></aparte-launcher></div>');
    const closed = await box(page, '.aparte-launcher__button');
    await page.locator('.aparte-launcher__button').click();
    const [frame, card, open] = [await box(page, '#frame'), await box(page, 'aparte-launcher'), await box(page, '.aparte-launcher__button')];
    expect(card.top).toBeGreaterThanOrEqual(frame.top);
    expect(card.bottom).toBeLessThanOrEqual(frame.bottom);
    expect([closed.height, open.height]).toEqual([48, 48]);
});

test('the pane buttons are there while one pane shows, and a pane keeps the display its app gave it', async ({ page }) => {
    const split = `<div class="aparte-btn-group" role="group"><button class="aparte-btn" data-aparte-split-pane="start">Chat</button><button class="aparte-btn" data-aparte-split-pane="end">Page</button></div>
        <div style="height:400px"><aparte-split><section>One</section><section class="mine">Two</section></aparte-split></div>`;
    await draw(page, split, '.mine{display:grid}');
    await expect(page.locator('.aparte-btn-group')).toBeHidden();
    expect(await page.evaluate(() => getComputedStyle(document.querySelector('.mine')!).display)).toBe('grid');
    await page.setViewportSize({ width: 600, height: 800 });
    await expect(page.locator('.aparte-btn-group')).toBeVisible();
    await expect(page.locator('.mine')).toBeHidden();
    await page.getByRole('button', { name: 'Page' }).click();
    expect(await page.evaluate(() => getComputedStyle(document.querySelector('.mine')!).display)).toBe('grid');
});

test('the status line keeps its place once the conversation has started', async ({ page }) => {
    await draw(page, '<div style="height:500px"><aparte-chat><aparte-chat-viewport></aparte-chat-viewport><aparte-chat-status text="Reading"></aparte-chat-status><aparte-composer></aparte-composer></aparte-chat></div>');
    const height = () => page.evaluate(() => document.querySelector('aparte-chat-viewport')!.getBoundingClientRect().height);
    expect((await box(page, 'aparte-chat-status')).height, 'nothing to hold under a welcome').toBe(0);
    await page.evaluate(() => (document.querySelector('aparte-chat-viewport') as unknown as { appendMessage(message: object): void }).appendMessage({ id: 'u', role: 'user', content: 'Hello' }));
    await page.waitForTimeout(50);
    const quiet = await height();
    await page.evaluate(() => document.querySelector('aparte-chat-status')!.setAttribute('visible', ''));
    expect(await height()).toBe(quiet);
});

test('the ring says what the words say: 41 % is 41 % of the turn', async ({ page }) => {
    await draw(page, '<aparte-context variant="ring" used="41000" window="100000"></aparte-context>');
    const read = await page.evaluate(() => {
        const value = document.querySelector<SVGCircleElement>('.aparte-context__value')!;
        const s = getComputedStyle(value);
        return { effect: s.vectorEffect, dash: parseFloat(s.strokeDasharray), path: value.getAttribute('pathLength'), room: Number(value.getAttribute('r')) + parseFloat(s.strokeWidth) / 2, half: value.ownerSVGElement!.viewBox.baseVal.width / 2 };
    });
    expect(read.effect).toBe('none');
    expect(read.path).toBe('100');
    expect(read.dash).toBeCloseTo(41, 0);
    expect(read.room, 'its line is whole inside its box').toBeLessThanOrEqual(read.half);
});
