/**
 * Framework-boundary smoke suite — runs against react, vue, svelte, angular and
 * vanilla (one Playwright project per app, same assertions). Every M6 bug lived
 * in exactly these behaviours yet passed the jsdom unit tests; this is the net
 * that would have caught them in the browser.
 */

import { test, expect } from '@playwright/test';
import { installLlmMock, MOCK_REPLY_MARK, MOCK_MODEL_ID, type LlmMock } from '../helpers/mock-llm.js';
import { collectPageErrors } from '../helpers/actions.js';
import { ChatPage } from '../helpers/chat.js';

let mock: LlmMock;

test.beforeEach(async ({ page }) => {
    mock = await installLlmMock(page);
});

test('mounts without runtime errors, and the idle status reserves no height', async ({ page }) => {
    // Catches the React-19 getter-only throw and the Angular double-`define`
    // crash — both surfaced as an uncaught error that blanked the page.
    const errors = collectPageErrors(page);
    const chat = new ChatPage(page);

    await page.goto('/');

    // Universal "the app rendered" markers — present whether the wrapper emits an
    // <aparte-chat> host (vanilla) or mounts the pieces directly (React/Vue/Svelte).
    await expect(chat.editor).toBeVisible();
    await expect(chat.viewport).toBeAttached();

    // The composer toolbar's child reaches the row on EVERY wrapper. Each passes it a
    // different way — a prop in React, a named slot in Vue/Svelte/Angular, a plain child
    // in vanilla — and a slot that silently drops its child renders no switch while every
    // geometry spec stays green. The approval-mode suite proves the mechanism on two apps;
    // this line is the per-wrapper half, which only a suite that runs on all six can make.
    await expect(chat.composerToolbar.locator('aparte-approval-mode')).toBeVisible();

    // The idle typing indicator must not reserve vertical space (an M6 regression
    // where aparte-chat-status stayed laid-out while invisible). Best-effort:
    // asserted wherever a status element is rendered.
    const idleStatus = page.locator('aparte-chat-status:not([visible])');
    if ((await idleStatus.count()) > 0) {
        const height = await idleStatus.first().evaluate((el) => (el as HTMLElement).offsetHeight);
        expect(height, 'idle aparte-chat-status must not reserve height').toBe(0);
    }

    // An EMPTY transcript must not scroll. The bottom spacer moved from host
    // padding into an ::after flex item (the sticky scroll button cannot enter
    // padding), and the pseudo paid the column's `gap` the padding never did:
    // 8px of overflow, a scrollbar beside the welcome state, and every geometry
    // spec green — they all measure with messages in, where the spacer recalc
    // absorbs the difference. Only the empty case shows it, so the empty case
    // is asserted.
    const emptyOverflow = await page.evaluate(() => {
        const host = document.querySelector('aparte-chat-viewport') as HTMLElement;
        const surface = (document.querySelector('.aparte-viewport-container') ?? host) as HTMLElement;
        return surface.scrollHeight - surface.clientHeight;
    });
    expect(emptyOverflow, 'an empty transcript must not overflow its box').toBeLessThanOrEqual(1);

    expect(errors, `uncaught page errors:\n${errors.join('\n')}`).toEqual([]);
});

test('model selector populates and ungates the composer', async ({ page }) => {
    const chat = new ChatPage(page);
    await page.goto('/');

    // Options render (empty on the async-race bug where subscribe ran after the
    // provider notify).
    await expect(chat.modelOptions.first()).toBeAttached({ timeout: 20_000 });

    // The require-model gate opens only once a model auto-selects.
    await chat.waitUngated();
});

test('a gated composer blocks send until a model is selected', async ({ page }) => {
    // Empty model list → nothing auto-selects → the require-model gate stays shut.
    // Proves the NEGATIVE path (a no-op gate would leave the composer un-gated and
    // pass the positive test above) and the model-gate CSS fix (dimmed opacity).
    await page.unrouteAll();
    mock = await installLlmMock(page, { emptyModels: true });
    const chat = new ChatPage(page);
    await page.goto('/');

    await expect(chat.gatedComposer).toBeVisible({ timeout: 20_000 });
    // The gate is DRAWN, not faded (UI audit, T15). This used to assert the composer's
    // opacity against `--aparte-disabled-opacity`: the whole group dimmed, and the send
    // glyph measured 2:1 on its own tile. Now each control says it itself — the send
    // button is disabled, on a neutral ground with the muted ink — and the group stays
    // at full opacity. An opacity creeping back onto the gated composer fails this.
    await expect(chat.gatedComposer).toHaveCSS('opacity', '1');
    await expect(chat.sendButton).toBeDisabled();

    // Typing + Enter must NOT send: core's submit() bails on the gate, so no
    // bubble appears and the input is NOT cleared (a real send clears it).
    await chat.type('should stay blocked');
    await chat.editor.press('Enter');

    await expect(chat.bubbles()).toHaveCount(0);
    await expect(chat.editor).toContainText('should stay blocked');
});

test('a sent message streams a reply, ordered after the user bubble, with the selected model in the request', async ({ page }) => {
    const chat = new ChatPage(page);
    await page.goto('/');
    await chat.sendAndSettle('ordering probe', { expect: MOCK_REPLY_MARK });

    await expect(chat.bubbles('user')).toContainText('ordering probe');

    // The user bubble must precede the assistant bubble in the DOM (React once
    // appended the assistant first). No example seeds a chat bubble before the
    // first send, so indices 0/1 are user/assistant.
    const roles = await chat.roles();
    expect(roles[0]).toBe('user');
    expect(roles[1]).toBe('assistant');

    // Markdown ran: the mock's `**aparte e2e mock**` rendered as <strong>.
    await expect(chat.lastReply.locator('strong').first()).toContainText(MOCK_REPLY_MARK);

    // The REAL request half ran end to end: the auto-selected model id and the
    // typed message actually reached the transport (not just the canned reply).
    const request = mock.lastChatRequest();
    expect(request?.model, 'the auto-selected model id must be sent').toBe(MOCK_MODEL_ID);
    expect(JSON.stringify(request?.messages), 'the typed message must be sent').toContain('ordering probe');
});

test('an app dressed as another product wears no parenthesis', async ({ page }) => {
    const chat = new ChatPage(page);
    await page.goto('/');
    await chat.sendAndSettle('Hello there', { expect: MOCK_REPLY_MARK });
    const drawn = await chat.bubbles('user').first().locator('.aparte-message-content').evaluate((box) => ({
        strokes: [getComputedStyle(box, '::before').borderInlineStartWidth, getComputedStyle(box, '::after').borderInlineEndWidth].filter((width) => parseFloat(width) > 0),
        family: getComputedStyle(box.querySelector('.aparte-content, .aparte-segments')!).fontFamily,
        ground: getComputedStyle(box).backgroundColor,
    }));
    expect(drawn.strokes).toEqual([]);
    expect(drawn.family).not.toMatch(/Palatino/);
    expect(drawn.ground, 'its own bubble').not.toBe('rgba(0, 0, 0, 0)');
});

test('the transcript scrolls once messages overflow', async ({ page }) => {
    // The only test here that drives SEVEN full turns; under WebKit + all six dev
    // servers in parallel it was measured at 41s against a 45s default, and failed
    // intermittently on whichever webkit project happened to be scheduled last.
    // `slow()` triples the budget instead of trimming turns (fewer turns might not
    // overflow the viewport, which is the whole assertion).
    test.slow();

    const chat = new ChatPage(page);
    await page.goto('/');

    // Enough turns to exceed the viewport height.
    for (let i = 0; i < 7; i++) await chat.sendAndSettle(`overflow turn ${i}`, { expect: MOCK_REPLY_MARK });

    // The scroll container differs by mode: framework-managed scrolls the
    // <aparte-chat-viewport> itself; the vanilla shell scrolls the inner
    // .aparte-viewport-container (the viewport is overflow:hidden).
    const metrics = await page.evaluate(() => {
        const el =
            document.querySelector('.aparte-viewport-container') ??
            document.querySelector('aparte-chat-viewport');
        if (!el) return { scrollHeight: 0, clientHeight: 0, overflowY: 'visible' };
        return {
            scrollHeight: el.scrollHeight,
            clientHeight: el.clientHeight,
            overflowY: getComputedStyle(el).overflowY,
        };
    });

    // Genuinely SCROLLABLE (not merely clipped by overflow:hidden)…
    expect(['auto', 'scroll'], 'scroll container must be scrollable, not overflow:hidden')
        .toContain(metrics.overflowY);
    // …AND actually overflowing (the flex-shrink bug made scrollHeight == clientHeight).
    expect(metrics.scrollHeight, 'content should overflow the scroll container')
        .toBeGreaterThan(metrics.clientHeight + 4);
});
