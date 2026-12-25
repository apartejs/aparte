/**
 * A message: where the person's sits, and what a reply is made of. Words, code, a table and sources
 * without a box around them, on the edge of the text.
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
test.use({ viewport: { width: 1000, height: 900 }, contextOptions: { reducedMotion: 'reduce' } });

type Thread = { appendMessage(message: object): void };
/** A chat whose thread holds these messages alone. */
const thread = async (page: Page, messages: object[], options: { css?: string; dir?: 'rtl'; theme?: 'dark'; width?: number } = {}): Promise<void> => {
    if (options.width) await page.setViewportSize({ width: options.width, height: 900 });
    await drawScene(page, js, whole + (options.css ?? ''), 'chat');
    await page.evaluate(async ([given, dir, theme]) => {
        if (dir) document.documentElement.dir = dir;
        if (theme) document.documentElement.setAttribute('data-aparte-theme', theme);
        document.body.innerHTML = '<div style="height:860px"><aparte-chat></aparte-chat></div>';
        const list = document.querySelector('aparte-chat-viewport') as unknown as Thread;
        for (const message of given) list.appendMessage(message);
        await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
    }, [messages, options.dir ?? null, options.theme ?? null] as const);
};
const file = (id: string) => ({ id, name: `${id}.pdf`, type: 'application/pdf', url: 'data:,x' });
const ASKED = { id: 'u1', role: 'user', content: 'Two files to read.', timestamp: 1766400000000, attachments: [file('a'), file('b')] };
const REPLY = { id: 'r1', role: 'assistant', content: 'The answer.' };

/** How far each part of the first message ends from the end of the column, and its first part from the start. */
const edges = (page: Page) => page.evaluate(() => {
    const message = document.querySelector('.aparte-message')!;
    const rtl = getComputedStyle(message).direction === 'rtl';
    const column = message.querySelector('.aparte-body')!.getBoundingClientRect();
    const glyph = [...message.querySelectorAll('.aparte-action-bar svg')].at(-1);
    const end = (el: Element) => { const r = el.getBoundingClientRect(); return Math.round(rtl ? r.left - column.left : column.right - r.right); };
    return {
        words: end(message.querySelector('.aparte-message-content')!), files: end([...message.querySelectorAll('.aparte-thumb')].at(-1)!), actions: end(glyph!),
        share: message.querySelector('.aparte-message-content')!.getBoundingClientRect().width / column.width,
        header: message.querySelector('.aparte-header')!.getBoundingClientRect().height,
    };
});

for (const [width, dir] of [[1000, undefined], [375, undefined], [1000, 'rtl'], [375, 'rtl']] as const) {
    test(`a person's words, files and actions end the column at ${width}px${dir ? ', right to left' : ''}`, async ({ page }) => {
        await thread(page, [ASKED, REPLY], { width, ...(dir && { dir }) });
        const read = await edges(page);
        expect(Math.abs(read.words)).toBe(0);
        expect(Math.abs(read.files)).toBe(0);
        // The glyph, or the edge the round of its button leaves it.
        expect(Math.abs(read.actions)).toBeLessThanOrEqual(1);
        expect(read.header, 'nobody is named: neither "You" nor an hour').toBe(0);
    });
}

test('a long message leaves the start of the column free', async ({ page }) => {
    await thread(page, [{ ...ASKED, content: 'A question with a good many words in it. '.repeat(20) }, REPLY]);
    expect((await edges(page)).share).toBeCloseTo(0.85, 2);
});

test('a person who has a name keeps it, and the hour', async ({ page }) => {
    await thread(page, [{ ...ASKED, author: { name: 'Marie' } }, REPLY]);
    expect((await edges(page)).header).toBeGreaterThan(10);
    await expect(page.locator('.aparte-name').first()).toHaveText('Marie');
    await expect(page.locator('.aparte-name').first()).toBeVisible();
});

test('three settings put a person\'s message back at the start, under its name, at the full width', async ({ page }) => {
    await thread(page, [{ ...ASKED, content: 'A question with a good many words in it. '.repeat(20) }, REPLY],
        { css: ':root{--aparte-message-user-align:flex-start;--aparte-message-user-header:flex;--aparte-message-user-max-width:100%}' });
    const read = await edges(page);
    expect(read.share).toBe(1);
    expect(read.header).toBeGreaterThan(10);
    expect(await page.evaluate(() => {
        const body = document.querySelector('.aparte-body')!.getBoundingClientRect();
        return [document.querySelector('.aparte-thumb')!, document.querySelector('.aparte-action-bar svg')!].map((el) => Math.abs(Math.round(el.getBoundingClientRect().left - body.left)));
    })).toEqual([0, 0]);
});

test('one setting takes "Assistant" away, and an assistant with a name keeps its own', async ({ page }) => {
    const css = ':root{--aparte-message-assistant-header:none}';
    await thread(page, [ASKED, REPLY]);
    await expect(page.locator('.aparte-message[data-role="assistant"] .aparte-name')).toBeVisible();
    await thread(page, [ASKED, REPLY, { ...REPLY, id: 'named', author: { id: 'ada', name: 'Ada' } }], { css });
    const names = page.locator('.aparte-message[data-role="assistant"] .aparte-name');
    await expect(names.first()).toBeHidden();
    await expect(names.last()).toHaveText('Ada');
    await expect(names.last()).toBeVisible();
});

test('the first action of a reply starts with its text', async ({ page }) => {
    await thread(page, [REPLY]);
    const [bar, text] = await page.evaluate(() => {
        const range = document.createRange();
        range.selectNodeContents(document.querySelector('.aparte-content')!);
        return [document.querySelector('.aparte-action-bar svg')!.getBoundingClientRect().left, range.getClientRects()[0]!.left];
    });
    expect(Math.abs(bar! - text!)).toBeLessThanOrEqual(1);
});

const TABLE = '<table><thead><tr><th>Day</th><th>Hours</th></tr></thead><tbody><tr><td>Monday</td><td>9 to 5</td></tr></tbody></table>';
/** Puts HTML where a Markdown provider writes it. */
const prose = (page: Page, html: string) => page.evaluate((given) => { document.querySelector('.aparte-content')!.innerHTML = given; }, html);

test('a table is its rows: no line between two columns, and its header is quiet', async ({ page }) => {
    await thread(page, [REPLY]);
    await prose(page, `<p>Before.</p>${TABLE}`);
    const read = await page.evaluate(() => {
        const muted = document.body.appendChild(document.createElement('i'));
        muted.style.color = 'var(--aparte-text-muted)';
        const cells = [...document.querySelectorAll('.aparte-content :is(th, td)')].map((el) => getComputedStyle(el));
        const head = getComputedStyle(document.querySelector('.aparte-content th')!);
        const range = document.createRange();
        range.selectNodeContents(document.querySelector('.aparte-content th')!);
        return { sides: cells.map((s) => [s.borderLeftWidth, s.borderRightWidth]).flat(), under: cells.map((s) => s.borderBottomWidth), head: [head.backgroundColor, head.color], muted: getComputedStyle(muted).color,
            start: range.getClientRects()[0]!.left - document.querySelector('.aparte-content')!.getBoundingClientRect().left };
    });
    expect(new Set(read.sides)).toEqual(new Set(['0px']));
    expect(new Set(read.under)).toEqual(new Set(['1px']));
    expect(read.head).toEqual(['rgba(0, 0, 0, 0)', read.muted]);
    expect(read.start, 'its first column starts with the text').toBeLessThanOrEqual(1);
});

const CODE = { id: 'r1', role: 'assistant', content: '', segments: [{ id: 'c', type: 'code', language: 'ts', content: 'const a = 1;' }] };
const code = (page: Page) => page.evaluate(() => {
    const card = document.querySelector('.aparte-segment-code')!;
    const head = getComputedStyle(card.querySelector('.aparte-code-header')!);
    const word = card.querySelector('.aparte-code-language')!;
    const range = document.createRange();
    range.selectNodeContents(card.querySelector('code')!);
    return { head: [head.backgroundColor, head.borderBottomWidth], asWritten: getComputedStyle(word).textTransform, start: Math.round(word.getBoundingClientRect().left - range.getClientRects()[0]!.left),
        ground: getComputedStyle(card).backgroundColor };
});
test('the language of a block of code is written as it is, over the code, on the same ground', async ({ page }) => {
    await thread(page, [CODE]);
    expect(await code(page)).toMatchObject({ head: ['rgba(0, 0, 0, 0)', '0px'], asWritten: 'none', start: 0 });
});
test('code kept dark in a light chat is dark to its header', async ({ page }) => {
    await thread(page, [CODE], { css: 'aparte-chat{--aparte-code-bg:#24292e}' });
    expect((await code(page)).ground).toBe('rgb(36, 41, 46)');
});

test('the copy button shows its hover in the dark', async ({ page }) => {
    await thread(page, [CODE], { theme: 'dark' });
    const copy = page.locator('.aparte-code-copy').first();
    const before = await copy.evaluate((el) => getComputedStyle(el).backgroundColor);
    await copy.hover();
    const after = await copy.evaluate((el) => {
        // What the hover paints, over the ground of the code: how far it moves the brightest channel.
        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = 1;
        const ink = canvas.getContext('2d')!;
        const paint = (color: string) => { ink.fillStyle = color; ink.fillRect(0, 0, 1, 1); return ink.getImageData(0, 0, 1, 1).data[1]!; };
        const ground = paint(getComputedStyle(el.closest('.aparte-segment-code')!).backgroundColor);
        return { color: getComputedStyle(el).backgroundColor, step: paint(getComputedStyle(el).backgroundColor) - ground };
    });
    expect(after.color).not.toBe(before);
    expect(after.step).toBeGreaterThanOrEqual(10);
});

test('a card keeps 16px above and below it', async ({ page }) => {
    await thread(page, [{ id: 'r1', role: 'assistant', content: '', segments: [
        { id: 'a', type: 'text', content: 'Above.' }, { id: 'b', type: 'text', content: 'card' }, { id: 'c', type: 'text', content: 'Below.' }] }]);
    const gaps = await page.evaluate(() => {
        const [above, between, below] = [...document.querySelectorAll('.aparte-segment-text')] as HTMLElement[];
        // What a card's plugin leaves: the block of code it replaced, bare, with the drawing inside.
        between!.outerHTML = '<div class="aparte-segment aparte-segment-code" data-aparte-bare><div class="aparte-code-content-wrapper"><pre data-aparte-drawn><div class="aparte-code-drawing" data-aparte-display data-aparte-bare><div class="aparte-card" style="height:80px"></div></div></pre></div></div>';
        const card = document.querySelector('.aparte-card')!.getBoundingClientRect();
        const line = (el: Element) => { const range = document.createRange(); range.selectNodeContents(el); return range.getBoundingClientRect(); };
        void below;
        const last = [...document.querySelectorAll('.aparte-segment-text')].at(-1)!;
        return [card.top - line(above!).bottom, line(last).top - card.bottom];
    });
    for (const gap of gaps) expect(gap).toBeGreaterThanOrEqual(16);
});

test('a quote is upright, in a reply and in the message box', async ({ page }) => {
    await thread(page, [REPLY]);
    await prose(page, '<blockquote><p>Said before.</p></blockquote><p><span class="aparte-tag aparte-inline-token" data-kind="quote"><span class="aparte-tag__label">said before</span></span></p>');
    expect(await page.evaluate(() => ['blockquote p', '.aparte-inline-token .aparte-tag__label'].map((s) => getComputedStyle(document.querySelector(`.aparte-content ${s}`)!).fontStyle))).toEqual(['normal', 'normal']);
});

test('the list of sources is drawn: our chevron, a number a line, links in the ink of the text', async ({ page }) => {
    await thread(page, [REPLY]);
    const read = await page.evaluate(() => {
        document.querySelector('.aparte-content')!.insertAdjacentHTML('afterend', '<details class="aparte-sources" open><summary class="aparte-sources__summary">2 sources</summary><ol class="aparte-sources__list">'
            + ['one', 'two'].map((w) => `<li class="aparte-sources__item"><a href="https://${w}.example">A page about ${w}</a><span class="aparte-sources__domain">${w}.example</span></li>`).join('') + '</ol></details>');
        const of = (s: string, pseudo?: string) => getComputedStyle(document.querySelector(s)!, pseudo);
        const ink = document.body.appendChild(document.createElement('i'));
        ink.style.color = 'var(--aparte-text)';
        return { link: of('.aparte-sources__item a').color, ink: getComputedStyle(ink).color, chevron: of('.aparte-sources__summary', '::after').content, marker: of('.aparte-sources__summary').listStyleType, list: of('.aparte-sources__list').listStyleType, number: of('.aparte-sources__item', '::before').width };
    });
    expect(read).toMatchObject({ link: read.ink, chevron: '""', marker: 'none', list: 'none', number: '18px' });
});
