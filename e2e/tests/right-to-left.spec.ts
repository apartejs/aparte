/**
 * The chat under `dir="rtl"`, measured in a browser.
 *
 * The logical-properties unit test reads the stylesheets; jsdom resolves neither `dir` nor
 * layout, so what a person sees in a right-to-left page was never checked. The first real
 * pass (2026-11-01) found four things wrong, each pinned here: code laid out from the right
 * (a JSON tool input's `{` at the end of its line), a formula drawn mirrored, the version
 * arrows pointing the wrong way, and an English reply in an Arabic page with its full stop
 * at the start of the line. An Arabic message stays right-to-left throughout.
 */
import { test, expect, type Page } from '@playwright/test';
import { installLlmMock, MOCK_REPLY_MARK, MOCK_CODE_MARK } from '../helpers/mock-llm.js';
import { collectPageErrors } from '../helpers/actions.js';
import { ChatPage } from '../helpers/chat.js';

const ARABIC = 'مرحبا، أريد مساعدة في طلبي';

/** The page right-to-left from its first node, as a host app sets `<html dir="rtl">`. */
async function rightToLeft(page: Page): Promise<void> {
    await page.addInitScript(() => {
        const set = () => document.documentElement?.setAttribute('dir', 'rtl');
        set();
        new MutationObserver(set).observe(document, { childList: true });
    });
}

/**
 * Which edge of its box a node's text sits against: `left` or `right`. Measured on its first
 * text node — a range over a block element is the whole line box in WebKit.
 */
const textSide = (page: Page, selector: string) => page.evaluate((sel) => {
    const el = document.querySelector(sel)!;
    const box = el.getBoundingClientRect();
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT, { acceptNode: (n) => (n.textContent?.trim() ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP) });
    const text = walker.nextNode()!;
    const range = document.createRange();
    range.selectNodeContents(text);
    const first = range.getClientRects()[0]!;
    return first.left - box.left < box.right - first.right ? 'left' : 'right';
}, selector);

test('an Arabic message reads right to left, an English reply left to right, in a right-to-left page', async ({ page }) => {
    const errors = collectPageErrors(page);
    await rightToLeft(page);
    await installLlmMock(page, { scenario: 'text' });
    const chat = new ChatPage(page);
    await page.goto('/');
    await chat.sendAndSettle(ARABIC, { expect: MOCK_REPLY_MARK });

    const dirOf = (locator: ReturnType<Page['locator']>) => locator.evaluate((el) => getComputedStyle(el).direction);
    await expect.poll(() => dirOf(chat.lastReply.locator('.aparte-segment-content').first())).toBe('ltr');
    const userText = page.locator('aparte-chat-bubble[data-role="user"] :is(.aparte-segment-content, .aparte-content)').filter({ hasText: ARABIC }).first();
    expect(await dirOf(userText)).toBe('rtl');
    expect(errors).toEqual([]);
});

test('code reads left to right in a right-to-left page', async ({ page }) => {
    await rightToLeft(page);
    await installLlmMock(page, { scenario: 'code' });
    const chat = new ChatPage(page);
    await page.goto('/');
    await chat.sendAndSettle(ARABIC, { expect: 'That is all' });

    const code = chat.segment('code').first().locator('code').first();
    await expect(code).toContainText(MOCK_CODE_MARK);
    expect(await code.evaluate((el) => getComputedStyle(el).direction)).toBe('ltr');
    expect(await textSide(page, 'aparte-chat-bubble .aparte-segment-code code')).toBe('left');
});

test('an Arabic reply opening with a formula and code stays right to left, its formula and code left to right', async ({ page }) => {
    await rightToLeft(page);
    await installLlmMock(page, { scenario: 'rtl-mixed' });
    const chat = new ChatPage(page);
    await page.goto('/');
    await chat.sendAndSettle(ARABIC, { expect: 'هذا كل شيء' });

    const dirOf = (locator: ReturnType<Page['locator']>) => locator.evaluate((el) => getComputedStyle(el).direction);
    // The message: its first letters are a formula's (and its hidden source), then `npm` —
    // none of which may decide the direction of an Arabic reply.
    await expect.poll(() => dirOf(chat.lastReply.locator('.aparte-segment-content').first())).toBe('rtl');
    const display = chat.lastReply.locator('.aparte-code-drawing[data-aparte-display]').first();
    await expect(display).toBeVisible({ timeout: 15_000 });
    expect(await dirOf(display)).toBe('ltr');
    expect(await dirOf(chat.lastReply.locator('code', { hasText: 'npm install' }).first())).toBe('ltr');
});

test('the version arrows point to the start and the end of a right-to-left row', async ({ page }) => {
    await rightToLeft(page);
    await installLlmMock(page, { scenario: 'text' });
    const chat = new ChatPage(page);
    await page.goto('/');
    await chat.sendAndSettle(ARABIC, { expect: MOCK_REPLY_MARK });
    await chat.lastReply.hover();
    await chat.action(chat.lastReply, 'retry').click();
    const prev = chat.lastReply.locator('.aparte-branch-prev button');
    await expect(prev).toBeVisible({ timeout: 15_000 });

    // "Previous" sits at the start of the row (the right, by the row's own mirroring); its
    // arrow is turned to point there, and so is "next"'s.
    expect(await prev.locator('> *').first().evaluate((el) => getComputedStyle(el).scale)).toBe('-1 1');
    expect(await chat.lastReply.locator('.aparte-branch-next button > *').first().evaluate((el) => getComputedStyle(el).scale)).toBe('-1 1');
});

test('the send arrow points to the left in a right-to-left composer, and only the send arrow', async ({ page }) => {
    // Polled, the glyph read afresh each time: the button rewrites its content as it settles
    // after the page loads, and a glyph read in that instant is already detached — its
    // computed `scale` is "" (CI, 2026-11-02), which says nothing about the arrow.
    const scaleOfSend = () => page.locator('aparte-composer-send[data-act="send"] svg').first().evaluate((el) => getComputedStyle(el).scale);
    await installLlmMock(page, { scenario: 'text' });
    await page.goto('/');
    await expect.poll(scaleOfSend).toBe('none');

    await rightToLeft(page);
    await page.reload();
    await expect.poll(scaleOfSend).toBe('-1 1');
});

test('a conversation titled in English keeps its own direction, and lines up with a right-to-left list', async ({ page }) => {
    await rightToLeft(page);
    await page.goto('/?scenario&fast');
    const title = page.locator('aparte-conversation-list .aparte-conv-item__title').filter({ hasText: 'Compare three frameworks' });
    await expect(title).toBeVisible();
    expect(await title.evaluate((el) => getComputedStyle(el).direction)).toBe('ltr');
    expect(await page.locator('aparte-conversation-list').evaluate((el) => getComputedStyle(el).direction)).toBe('rtl');
    // Flush with the list's start, as its date headings are. Chromium reads only
    // `-webkit-match-parent`: with the unprefixed keyword alone the titles sat on the left.
    await title.evaluate((el) => el.setAttribute('data-shot', ''));
    expect(await textSide(page, '[data-shot]')).toBe('right');
});

test('the input follows what is typed in it, and an empty one the page', async ({ page }) => {
    await rightToLeft(page);
    await installLlmMock(page, { scenario: 'text' });
    await page.goto('/');
    const editor = page.locator('aparte-composer-input .aparte-ci-editor').first();
    await expect(editor).toBeVisible();
    expect(await editor.evaluate((el) => getComputedStyle(el).unicodeBidi)).toBe('plaintext');
    expect(await editor.evaluate((el) => getComputedStyle(el).direction)).toBe('rtl');

    await editor.click();
    await page.keyboard.type('Hello there.');
    expect(await textSide(page, 'aparte-composer-input .aparte-ci-editor')).toBe('left');
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.type(ARABIC);
    expect(await textSide(page, 'aparte-composer-input .aparte-ci-editor')).toBe('right');
});

// The second RTL audit (2026-11-02): four surfaces only a laid-out page can judge.

test('the approval panel shows its arguments left to right, and the question in its own direction', async ({ page }) => {
    await rightToLeft(page);
    const chat = new ChatPage(page);
    await page.goto('/?scenario');
    await expect(chat.approvalMode.locator('aparte-select')).toBeVisible();
    await chat.send('what is the weather?');
    const panel = page.locator('.aparte-elic-panel.aparte-approval-panel');
    const args = panel.locator('.aparte-approval-args');
    await expect(args).toContainText('Lille');
    // The composer takes the panel out of <aparte-elicitation> to show it: the code rule
    // has to reach it there, or the JSON reads `}` first.
    // One line for each argument: its value reads in its own direction, its name where the page's does.
    const said = args.locator('dd, code').first();
    expect(await said.evaluate((el) => getComputedStyle(el).direction)).toBe('ltr');
    await expect(panel.locator('.aparte-elic-message')).toHaveAttribute('dir', 'auto');
});

test('an answer written in English keeps its question mark at its end, and stays beside its number', async ({ page }) => {
    await rightToLeft(page);
    await page.goto('/');
    await page.evaluate(() => {
        type Config = { requestUserInput(request: unknown): Promise<unknown> };
        const config = (window as unknown as Record<symbol, Config>)[Symbol.for('aparte.globalConfig.2')]!;
        void config.requestUserInput({
            message: 'Which one?',
            schema: { type: 'enum', allowOther: false, options: [{ value: 'a', label: 'Blue?' }, { value: 'b', label: 'Green?', description: 'Or not?' }] },
            target: document.querySelector('aparte-chat'),
        });
    });
    const answers = page.locator('.aparte-elic-option--command');
    await expect(answers).toHaveCount(2);
    const lines = await answers.evaluateAll((boxes) => boxes.flatMap((box) => {
        const number = box.querySelector('kbd')!.getBoundingClientRect();
        const walker = document.createTreeWalker(box, NodeFilter.SHOW_TEXT, { acceptNode: (n) => (n.parentElement!.closest('kbd') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT) });
        const out: { text: string; endsOnTheRight: boolean; besideItsNumber: boolean }[] = [];
        for (let n = walker.nextNode() as Text | null; n; n = walker.nextNode() as Text | null) {
            const text = n;
            const letter = (i: number): DOMRect => { const range = document.createRange(); range.setStart(text, i); range.setEnd(text, i + 1); return range.getBoundingClientRect(); };
            const [first, last] = [letter(0), letter(text.data.length - 1)];
            out.push({ text: text.data, endsOnTheRight: last.left > first.left, besideItsNumber: number.left - last.right > 0 && number.left - last.right < 24 });
        }
        return out;
    }));
    expect(lines).toEqual(['Blue?', 'Green?', 'Or not?'].map((text) => ({ text, endsOnTheRight: true, besideItsNumber: true })));
});

test('the citation card reads in its chip\'s direction, its arrows pointing out', async ({ page }) => {
    await rightToLeft(page);
    await installLlmMock(page, { scenario: 'citations', pace: 40 });
    const chat = new ChatPage(page);
    await page.goto('/');
    await chat.sendAndSettle('why is the sky blue?');
    await chat.lastReply.locator('.aparte-citation').first().click();
    const card = page.locator('.aparte-citation-card');
    await expect(card).toBeVisible();
    await expect(card).toHaveAttribute('dir', 'rtl');
    const arrows = card.locator('.aparte-citation-card__pager button > *');
    await expect(arrows).toHaveCount(2);
    expect(await arrows.evaluateAll((all) => all.map((el) => getComputedStyle(el).scale))).toEqual(['-1 1', '-1 1']);
    await expect(card.locator('.aparte-citation-card__title')).toHaveAttribute('dir', 'auto');
});

test('a tooltip above its anchor is centred on it in a right-to-left page', async ({ page }) => {
    await rightToLeft(page);
    await page.goto('/');
    const gap = await page.evaluate(() => {
        const anchor = document.createElement('span');
        anchor.className = 'aparte-tooltip-anchor';
        anchor.style.cssText = 'position: fixed; top: 200px; inset-inline-start: 300px';
        anchor.innerHTML = '<button type="button">Anchor</button><span class="aparte-tooltip" data-side="top">A tooltip that is wider than its anchor</span>';
        document.body.append(anchor);
        const a = anchor.getBoundingClientRect();
        const t = anchor.querySelector('.aparte-tooltip')!.getBoundingClientRect();
        anchor.remove();
        return Math.abs((a.left + a.right) / 2 - (t.left + t.right) / 2);
    });
    expect(gap).toBeLessThan(2);
});

test('the context gauge\'s panel stays on screen near the left edge of a right-to-left page', async ({ page }) => {
    await rightToLeft(page);
    await page.goto('/');
    await page.evaluate(() => {
        const gauge = document.createElement('aparte-context');
        gauge.setAttribute('window', '128000');
        gauge.setAttribute('used', '64000');
        gauge.style.cssText = 'position: fixed; left: 12px; top: 420px';
        document.body.append(gauge);
    });
    await page.locator('aparte-context .aparte-context__toggle').click();
    const panel = page.locator('aparte-context .aparte-context__panel');
    await expect(panel).toBeVisible();
    expect((await panel.boundingBox())!.x).toBeGreaterThanOrEqual(0);
});

test('a tool row\'s detail and a reasoning block put their indent beside their rule, on the right', async ({ page }) => {
    // Their rule is `border-inline-start`, the RIGHT edge in a right-to-left chat, but the
    // indent came from physical shorthands that set the LEFT padding: the Input/Output panels
    // and the reasoning text sat flush against the rule, with an empty strip on the other side.
    await rightToLeft(page);
    await page.goto('/');
    await expect(page.locator('aparte-chat-viewport')).toBeVisible();
    const sides = await page.evaluate(() => {
        const host = document.createElement('div');
        host.setAttribute('dir', 'rtl');
        host.innerHTML = '<div class="aparte-tool-detail">x</div><div class="aparte-segment-thinking"><div class="aparte-thinking-content">x</div></div>';
        document.body.appendChild(host);
        const read = (sel: string) => {
            const style = getComputedStyle(host.querySelector(sel)!);
            return { right: parseFloat(style.paddingRight), left: parseFloat(style.paddingLeft) };
        };
        return { detail: read('.aparte-tool-detail'), content: read('.aparte-thinking-content') };
    });
    for (const [part, { right, left }] of Object.entries(sides)) {
        expect(right, `${part}: the indent is on the side of the rule`).toBeGreaterThan(left);
    }
});

test('a tool row\'s detail is set off its rule by a margin on the rule\'s side', async ({ page }) => {
    // The detail's offset from the row is a margin, changed with the padding and never measured:
    // a margin turned back into `margin-left` passed the test above.
    await rightToLeft(page);
    await page.goto('/');
    await expect(page.locator('aparte-chat-viewport')).toBeVisible();
    const margin = await page.evaluate(() => {
        const host = document.createElement('div');
        host.setAttribute('dir', 'rtl');
        host.innerHTML = '<div class="aparte-tool-detail">x</div>';
        document.body.appendChild(host);
        const style = getComputedStyle(host.firstElementChild!);
        return { right: parseFloat(style.marginRight), left: parseFloat(style.marginLeft) };
    });
    expect(margin.right).toBeGreaterThan(margin.left);
});

test('a reasoning block written in English in a right-to-left chat keeps its indent beside the rail', async ({ page }) => {
    // The panel reads its own direction (`dir="auto"`): English reasoning (common with R1 and Qwen
    // models) resolves it to left-to-right, and its logical indent went to the LEFT, while the
    // rail, on the block, follows the chat: on the RIGHT, with the text flush against it.
    await rightToLeft(page);
    await page.goto('/');
    await expect(page.locator('aparte-chat-viewport')).toBeVisible();
    const sides = await page.evaluate(() => {
        const host = document.createElement('div');
        host.setAttribute('dir', 'rtl');
        document.body.appendChild(host);
        const bubble = document.createElement('aparte-chat-bubble') as HTMLElement & { setSegments(s: unknown[]): void };
        bubble.setAttribute('message-id', 'rtl-thinking');
        bubble.setAttribute('data-role', 'assistant');
        host.appendChild(bubble);
        bubble.setSegments([{ id: 't1', type: 'thinking', content: 'The user asks about the weather.', collapsed: false }]);
        const block = bubble.querySelector('.aparte-segment-thinking')!;
        const panel = block.querySelector('.aparte-thinking-content')!;
        const rail = getComputedStyle(block);
        const indent = getComputedStyle(panel);
        return {
            railRight: parseFloat(rail.borderRightWidth),
            railLeft: parseFloat(rail.borderLeftWidth),
            right: parseFloat(indent.paddingRight),
            left: parseFloat(indent.paddingLeft),
            dir: getComputedStyle(panel).direction,
            blockDir: rail.direction,
            bubbleDir: getComputedStyle(bubble).direction,
        };
    });
    expect(sides.dir, 'the panel reads its English text left to right').toBe('ltr');
    // The rail is the block's `border-inline-start` (zero wide by default; a theme draws it): the block's side.
    expect(sides.blockDir, 'the block follows the chat').toBe('rtl');
    expect(sides.right, 'the indent is beside the rail').toBeGreaterThan(sides.left);
});

test('a compact weather card clears its accent bar on the bar\'s side', async ({ page }) => {
    // The 4px bar is at `inset-inline-start` (the right, here), and the extra 4px clearing it was
    // a physical `padding-left`: the gap sat on the far side.
    await rightToLeft(page);
    await page.goto('/?scenario&plugin-card');
    const chat = new ChatPage(page);
    await chat.send('what is the weather?');
    await page.locator('.aparte-elic-panel.aparte-approval-panel').locator('.aparte-approval-option--affirm').click();
    // A weather card drawn: its stylesheet is on the page.
    await expect(page.locator('.aparte-weather__location').first()).toBeVisible({ timeout: 15000 });
    const pad = await page.evaluate(() => {
        const host = document.createElement('div');
        host.setAttribute('dir', 'rtl');
        host.innerHTML = '<div class="aparte-weather__compact">x</div>';
        document.body.appendChild(host);
        const style = getComputedStyle(host.firstElementChild!);
        return { right: parseFloat(style.paddingRight), left: parseFloat(style.paddingLeft) };
    });
    expect(pad.right).toBeGreaterThan(pad.left);
});
