/**
 * A reply goes on when the person opens another conversation, on every framework.
 *
 * Opening one used to cut it: the request was aborted and what had arrived was kept. It is written,
 * saved and paid for out of sight now, its row says when it is over, and whoever opens the
 * conversation again finds the reply itself, live while it is still being written.
 *
 * The stream is HELD, so that each step lands where it is meant to: no timer to lose a race against.
 */
import { test, expect, type Locator, type Page } from '@playwright/test';
import { installLlmMock, MOCK_REPLY_MARK } from '../helpers/mock-llm.js';
import { collectPageErrors } from '../helpers/actions.js';
import { ChatPage } from '../helpers/chat.js';

const ASKED = 'a story while I look elsewhere';
const row = (page: Page): Locator => page.locator('aparte-conversation-list .aparte-conv-item').filter({ hasText: ASKED });

/** A question whose reply has begun, and the person on a new chat. */
async function leave(page: Page) {
    const errors = collectPageErrors(page);
    const mock = await installLlmMock(page, { pace: 40 });
    const chat = new ChatPage(page);
    await page.goto('/');
    await mock.hold();
    await chat.send(ASKED);
    await mock.release(1);
    await expect.poll(async () => ((await chat.lastReply.locator('.aparte-message-content').textContent()) ?? '').trim().length, { timeout: 15_000 }).toBeGreaterThan(3);
    await page.locator('#new-chat').click();
    await expect(chat.bubbles()).toHaveCount(0);
    return { errors, mock, chat };
}

test('it is whole when the person comes back, and its row said so', async ({ page }) => {
    const { errors, mock, chat } = await leave(page);
    // The chat on screen is free: nothing of the other reply shows in it.
    await expect(chat.sendAct).toHaveAttribute('data-act', 'send');
    await expect(row(page)).toHaveAttribute('data-status', 'running');
    await mock.resume();
    await expect(row(page)).toHaveAttribute('data-status', 'unread', { timeout: 15_000 });
    await expect(chat.bubbles()).toHaveCount(0);

    await row(page).getByText(ASKED).click();
    await expect(chat.lastReply).toContainText(MOCK_REPLY_MARK);
    expect(await chat.roles()).toEqual(['user', 'assistant']);
    await expect(row(page)).not.toHaveAttribute('data-status');
    // And the conversation goes on from there.
    await chat.sendAndSettle('go on', { expect: MOCK_REPLY_MARK });
    expect(await chat.roles()).toEqual(['user', 'assistant', 'user', 'assistant']);
    expect(errors, `uncaught page errors:\n${errors.join('\n')}`).toEqual([]);
});

test('opened again before its end, it is the same reply, still being written, and Stop stops it', async ({ page }) => {
    const { errors, mock, chat } = await leave(page);
    await mock.release(1);
    await row(page).getByText(ASKED).click();
    await expect(chat.sendAct).toHaveAttribute('data-act', 'stop');
    expect(await chat.roles()).toEqual(['user', 'assistant']);
    await chat.sendButton.click();
    await expect(chat.sendAct).toHaveAttribute('data-act', 'send');
    await expect(row(page)).not.toHaveAttribute('data-status');
    expect(errors, `uncaught page errors:\n${errors.join('\n')}`).toEqual([]);
});

test('the row’s menu stops it without opening it', async ({ page }) => {
    const { errors, chat } = await leave(page);
    await row(page).hover();
    await row(page).locator('[data-aparte-part="trigger"]').click();
    await page.getByRole('menuitem', { name: 'Stop' }).click();
    await expect(row(page)).not.toHaveAttribute('data-status');
    await expect(chat.bubbles()).toHaveCount(0);
    expect(errors, `uncaught page errors:\n${errors.join('\n')}`).toEqual([]);
});
