/**
 * ↑ in an empty composer opens your last message for editing — the half only a browser can prove.
 *
 * The unit suite says which message opens and when the key is left alone
 * (`arrow-up-edits-your-last-message.test.ts`). jsdom moves no caret and runs no real keyboard,
 * so it cannot say what a person sees: the key pressed in the field they are typing in opens the
 * editor with the caret in it, Enter saves, and Escape brings them back to where they were.
 *
 * On every example: "the chat" is `<aparte-chat>` in raw core and under Angular, and a
 * `[data-aparte-chat]` div under React, Vue and Svelte. The examples turn editing on.
 */

import { test, expect } from '@playwright/test';
import { installLlmMock, MOCK_REPLY_MARK } from '../helpers/mock-llm.js';
import { collectPageErrors } from '../helpers/actions.js';
import { ChatPage } from '../helpers/chat.js';

test.beforeEach(async ({ page }) => {
    await installLlmMock(page);
});

test('ArrowUp in the empty field edits the last message, and Enter re-sends it', async ({ page }) => {
    const errors = collectPageErrors(page);
    const chat = new ChatPage(page);
    await page.goto('/');
    await chat.sendAndSettle('first wording', { expect: MOCK_REPLY_MARK });

    const readEdits = await chat.recordEvents<{ messageId: string; content: string }>('aparte-edit');
    await chat.editor.click();
    await page.keyboard.press('ArrowUp');

    const userBubble = chat.bubbles('user').last();
    const inlineEditor = userBubble.locator('[contenteditable="true"]').first();
    await expect(inlineEditor).toBeFocused();
    await expect(inlineEditor).toContainText('first wording');

    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.type('second wording');
    await page.keyboard.press('Enter');

    await expect.poll(async () => (await readEdits()).at(-1)?.content, { timeout: 10_000 }).toContain('second wording');
    await expect(inlineEditor).toBeHidden();
    expect(errors, `uncaught page errors:\n${errors.join('\n')}`).toEqual([]);
});

test('Escape closes the editor and gives the field back', async ({ page }) => {
    const chat = new ChatPage(page);
    await page.goto('/');
    await chat.sendAndSettle('keep me', { expect: MOCK_REPLY_MARK });

    await chat.editor.click();
    await page.keyboard.press('ArrowUp');
    const inlineEditor = chat.bubbles('user').last().locator('[contenteditable="true"]').first();
    await expect(inlineEditor).toBeFocused();

    await page.keyboard.press('Escape');
    await expect(inlineEditor).toBeHidden();
    await expect(chat.editor).toBeFocused();
    await expect(chat.bubbles('user').last()).toContainText('keep me');
});

test('with a draft in the field, ArrowUp only moves the caret', async ({ page }) => {
    const chat = new ChatPage(page);
    await page.goto('/');
    await chat.sendAndSettle('earlier', { expect: MOCK_REPLY_MARK });

    await chat.editor.click();
    await page.keyboard.type('a draft');
    await page.keyboard.press('ArrowUp');

    await expect(chat.editor).toBeFocused();
    await expect(chat.editor).toHaveText('a draft');
    await expect(chat.bubbles('user').last().locator('[contenteditable="true"]')).toHaveCount(0);
});
