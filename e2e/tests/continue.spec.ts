/**
 * Continuing a reply cut off at the length limit — the half only a browser can prove.
 *
 * The unit suites say what the request carries and where the words land
 * (`a-cut-reply-is-continued-in-place.test.ts`, `a-cut-reply-offers-continue.test.ts`). Here the
 * whole path runs: the example site's local providers declare `continue: { prompt }`, the mock
 * stops the first reply with `finish_reason: 'length'`, and Continue carries it on in the same
 * bubble — with no second version beside it, and only under the last reply.
 */

import { test, expect } from '@playwright/test';
import { installLlmMock, MOCK_CUT_FIRST, MOCK_CUT_REST, type LlmMock } from '../helpers/mock-llm.js';
import { collectPageErrors } from '../helpers/actions.js';
import { ChatPage } from '../helpers/chat.js';

let mock: LlmMock;
test.beforeEach(async ({ page }) => {
    mock = await installLlmMock(page, { scenario: 'cut-off' });
});

test('Continue carries a reply cut off on in the same bubble', async ({ page }) => {
    const errors = collectPageErrors(page);
    const chat = new ChatPage(page);
    await page.goto('/');
    await chat.sendAndSettle('Tell me a story', { expect: MOCK_CUT_FIRST });

    const note = chat.lastReply.locator('.aparte-finish-note');
    await expect(note).toContainText("Cut off at the model’s length limit.");
    const button = note.locator('[data-action="continue"] button');
    await expect(button).toBeVisible();
    await button.click();

    await expect(chat.lastReply).toContainText(MOCK_CUT_FIRST + MOCK_CUT_REST);
    await expect(chat.lastReply.locator('.aparte-finish-note')).toHaveCount(0);
    await expect(chat.bubbles('assistant')).toHaveCount(1);
    await expect(chat.lastReply.locator('.aparte-branch-picker')).toBeHidden();

    // The request carried the reply so far, then the example's own words asking to go on.
    const messages = mock.lastChatRequest()?.['messages'] as Array<{ role: string; content: unknown }>;
    expect(messages.at(-2)).toEqual({ role: 'assistant', content: MOCK_CUT_FIRST });
    expect(messages.at(-1)?.role).toBe('user');
    expect(errors, `uncaught page errors:\n${errors.join('\n')}`).toEqual([]);
});

test('only the last reply offers Continue', async ({ page }) => {
    const chat = new ChatPage(page);
    await page.goto('/');
    await chat.sendAndSettle('Tell me a story', { expect: MOCK_CUT_FIRST });
    await chat.sendAndSettle('Another one', { expect: MOCK_CUT_FIRST });

    const [first, last] = [chat.bubbles('assistant').first(), chat.lastReply];
    await expect(first.locator('.aparte-finish-note')).toBeVisible();
    await expect(first.locator('[data-action="continue"] button')).toBeHidden();
    await expect(last.locator('[data-action="continue"] button')).toBeVisible();
});

/**
 * The words Continue adds are saved. The reply was in the store already, cut: in raw core the
 * conversation manager held the very message the viewport writes into, found nothing changed
 * at the end of the turn, and a reload brought back the cut reply. `?persist` keeps what the
 * manager saves across a reload.
 */
test('what Continue wrote is still there after a reload', async ({ page }) => {
    const chat = new ChatPage(page);
    await page.goto('/?persist&fast');
    await chat.sendAndSettle('Tell me a story', { expect: MOCK_CUT_FIRST });
    await chat.lastReply.locator('.aparte-finish-note [data-action="continue"] button').click();
    await expect(chat.lastReply).toContainText(MOCK_CUT_FIRST + MOCK_CUT_REST);
    await expect(chat.streaming()).toHaveCount(0);

    await page.reload();
    await page.locator('aparte-conversation-list').getByText('Tell me a story').click();

    await expect(chat.bubbles('user')).toHaveCount(1);
    await expect(chat.lastReply).toContainText(MOCK_CUT_FIRST + MOCK_CUT_REST);
    await expect(chat.lastReply.locator('.aparte-finish-note')).toHaveCount(0);
});
