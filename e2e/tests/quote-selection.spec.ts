/**
 * Quoting part of a reply — the half only a browser can prove.
 *
 * The unit suite says which selections are quotable and what the pill carries
 * (`quote-selection.test.ts`). jsdom has no layout and no real pointer, so it cannot say what a
 * person does: select with the mouse, see the button over the words, press it without losing
 * the selection, and send a message the model receives with the quote in it. The keyboard path
 * is the reply's own "Quote" action. The example site calls `setupQuoteSelection()`.
 */

import { test, expect } from '@playwright/test';
import { installLlmMock, MOCK_REPLY_MARK, type LlmMock } from '../helpers/mock-llm.js';
import { collectPageErrors } from '../helpers/actions.js';
import { ChatPage } from '../helpers/chat.js';

let mock: LlmMock;
test.beforeEach(async ({ page }) => {
    mock = await installLlmMock(page);
});

/** The text the person last sent the model. */
function lastUserText(): string {
    const messages = (mock.lastChatRequest()?.['messages'] ?? []) as Array<{ role: string; content: unknown }>;
    const last = messages.filter((m) => m.role === 'user').at(-1)?.content;
    return typeof last === 'string' ? last : JSON.stringify(last);
}

test('a passage selected with the mouse is quoted into the message the model receives', async ({ page }) => {
    const errors = collectPageErrors(page);
    const chat = new ChatPage(page);
    await page.goto('/');
    await chat.sendAndSettle('Hello', { expect: MOCK_REPLY_MARK });

    // Three clicks select the reply's first paragraph, as a person about to quote it does.
    await chat.lastReply.locator('.aparte-segment-text').first().click({ clickCount: 3, position: { x: 12, y: 10 } });
    const button = page.locator('.aparte-quote-btn');
    await expect(button).toBeVisible();
    await expect(button).toContainText('Quote');

    await button.click();
    const pill = chat.editor.locator('.aparte-inline-token[data-kind="quote"]');
    await expect(pill).toBeVisible();
    await expect(chat.editor).toBeFocused();
    await expect(button).toBeHidden();

    await page.keyboard.type('Why?');
    await page.keyboard.press('Enter');
    await expect.poll(lastUserText, { timeout: 10_000 }).toMatch(/^> Hello from the aparte e2e mock[\s\S]*\n\n ?Why\?$/);
    expect(errors, `uncaught page errors:\n${errors.join('\n')}`).toEqual([]);
});

test('Escape closes the button and leaves the selection', async ({ page }) => {
    const chat = new ChatPage(page);
    await page.goto('/');
    await chat.sendAndSettle('Hello', { expect: MOCK_REPLY_MARK });

    await chat.lastReply.locator('.aparte-segment-text').first().dblclick({ position: { x: 12, y: 10 } });
    const button = page.locator('.aparte-quote-btn');
    await expect(button).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(button).toBeHidden();
    expect(await page.evaluate(() => String(document.getSelection()).trim())).not.toBe('');
});

test('the reply\'s Quote action, from the keyboard, quotes the whole reply', async ({ page }) => {
    const chat = new ChatPage(page);
    await page.goto('/');
    await chat.sendAndSettle('Hello', { expect: MOCK_REPLY_MARK });

    await chat.lastReply.locator('.aparte-action-btn[data-action="custom:quote"]').focus();
    await page.keyboard.press('Enter');

    const pill = chat.editor.locator('.aparte-inline-token[data-kind="quote"]');
    await expect(pill).toBeVisible();
    await expect(chat.editor).toBeFocused();
    await page.keyboard.type('Go on');
    await page.keyboard.press('Enter');
    await expect.poll(lastUserText, { timeout: 10_000 }).toMatch(/^> Hello from the aparte e2e mock\. This is a second line[\s\S]*Go on$/);
});
