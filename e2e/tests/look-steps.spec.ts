/**
 * The steps of a reply: reasoning, a tool, a turn folded behind one line. One quiet line each, on the
 * edge of the text, and what a line folds hangs under it.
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

/** The start edge, the height and the place of the parts of a line, in the page's pixels. */
const line = (page: Page, summary: string, parts: { label: string; chevron?: string; body?: string }) => page.evaluate(([selector, given]) => {
    const box = (el: Element | null | undefined) => el?.getBoundingClientRect();
    const row = document.querySelector(selector)!;
    const start = (el: Element): number => {
        // The first thing drawn in it: a glyph, or the words themselves.
        const range = document.createRange();
        range.selectNodeContents(el);
        return Math.min(...[...el.querySelectorAll('svg')].map((svg) => svg.getBoundingClientRect().left), ...[...range.getClientRects()].filter((r) => r.width > 0).map((r) => r.left));
    };
    const label = box(row.querySelector(given.label))!;
    const chevron = given.chevron ? box(row.querySelector(given.chevron)) : undefined;
    const body = given.body ? row.parentElement!.querySelector(given.body) : null;
    return { start: start(row), height: box(row)!.height, after: chevron ? chevron.left - label.right : null, rule: body ? getComputedStyle(body).borderInlineStartWidth : null };
}, [summary, parts] as const);

test('reasoning, a tool and a turn start on the edge of the text, are as high, and end with their chevron', async ({ page }) => {
    await drawScene(page, js, whole, 'chat');
    await page.evaluate(() => {
        const { aparteGlobalConfig } = (window as unknown as { A: { aparteGlobalConfig: { registerToolDisplay(name: string, display: object): void; setTurnSummary(on: boolean): void } } }).A;
        aparteGlobalConfig.registerToolDisplay('read_file', { label: 'Read', details: true });
        const thread = document.querySelector('aparte-chat-viewport') as unknown as { appendMessage(message: object): void };
        const call = { type: 'tool_call', status: 'resolved', toolCall: { id: 't', name: 'read_file', input: { path: 'src/hours.ts' } }, result: 'ok' };
        thread.appendMessage({ id: 'r9', role: 'assistant', content: '', segments: [{ id: 'k9', type: 'thinking', content: 'I read it first.', collapsed: false }, { id: 't9', type: 'text', content: 'The words of the reply.' }, { ...call, id: 'c9' }, { ...call, id: 'd9' }] });
    });
    const reply = 'aparte-chat-bubble[message-id="r9"], aparte-chat-bubble:last-of-type';
    const text = await page.evaluate((selector) => {
        const range = document.createRange();
        range.selectNodeContents([...document.querySelectorAll(selector)].at(-1)!.querySelector('.aparte-segment-text')!);
        return range.getClientRects()[0]!.left;
    }, reply);
    await page.evaluate(() => { document.querySelectorAll('aparte-chat-bubble:last-of-type .aparte-segment-tool-call details, aparte-chat-bubble:last-of-type details.aparte-segment-tool-call').forEach((el) => { (el as HTMLDetailsElement).open = true; }); });
    const last = 'aparte-chat-bubble:last-of-type';
    const reasoning = await line(page, `${last} .aparte-thinking-header`, { label: ':scope > :first-child', chevron: '.aparte-accordion__icon', body: '.aparte-thinking-content' });
    const tool = await line(page, `${last} .aparte-tool-summary`, { label: '.aparte-tool-name', chevron: '.aparte-tool-toggle', body: '.aparte-tool-detail' });
    for (const [name, row] of [['reasoning', reasoning], ['a tool', tool]] as const) {
        expect(Math.abs(row.start - text), `${name} starts with the text`).toBeLessThanOrEqual(1.5);
        expect(row.height, `${name} is one line`).toBe(32);
        expect(row.after!, `${name} ends with its chevron`).toBeGreaterThanOrEqual(0);
        expect(row.rule, `what ${name} folds hangs from a rule`).toBe('1px');
    }
});

test('a step that worked keeps its mark and says no word; one that failed says it in the ink of an error', async ({ page }) => {
    await drawScene(page, js, whole, 'chat');
    const read = await page.evaluate(() => {
        const { aparteGlobalConfig } = (window as unknown as { A: { aparteGlobalConfig: { registerToolDisplay(name: string, display: object): void } } }).A;
        aparteGlobalConfig.registerToolDisplay('agent', { label: 'Reader', quiet: false });
        const thread = document.querySelector('aparte-chat-viewport') as unknown as { appendMessage(message: object): void };
        const call = (id: string, status: string) => ({ id, type: 'tool_call', status, toolCall: { id, name: 'agent', input: {} }, result: 'x' });
        thread.appendMessage({ id: 'r9', role: 'assistant', content: '', segments: [call('a', 'resolved'), call('b', 'failed')] });
        const ink = document.body.appendChild(document.createElement('i'));
        ink.style.color = 'var(--aparte-error-ink)';
        const states = [...document.querySelectorAll('aparte-chat-bubble:last-of-type .aparte-tool-state')].map((el) => ({ size: getComputedStyle(el).fontSize, color: getComputedStyle(el).color, words: el.textContent!.trim(), glyph: el.querySelector('svg')!.getBoundingClientRect().width }));
        return { states, error: getComputedStyle(ink).color };
    });
    expect(read.states[0]).toMatchObject({ size: '0px', glyph: 14 });
    expect(read.states[0]!.words, 'a screen reader still hears it').not.toBe('');
    expect(read.states[1]).toMatchObject({ color: read.error, glyph: 14 });
    expect(read.states[1]!.size).not.toBe('0px');
});

test('two steps that follow each other hang on one thread, and a step after words does not', async ({ page }) => {
    await drawScene(page, js, whole, 'chat');
    const threads = await page.evaluate(() => {
        const thread = document.querySelector('aparte-chat-viewport') as unknown as { appendMessage(message: object): void };
        const call = (id: string) => ({ id, type: 'tool_call', status: 'resolved', toolCall: { id, name: 'search', input: {} } });
        thread.appendMessage({ id: 'r9', role: 'assistant', content: '', segments: [call('a'), call('b'), { id: 't', type: 'text', content: 'Words.' }, call('c')] });
        return [...document.querySelectorAll('aparte-chat-bubble:last-of-type .aparte-segment-tool-call')].map((row) => getComputedStyle(row, '::before').content !== 'none');
    });
    expect(threads).toEqual([false, true, false]);
});
