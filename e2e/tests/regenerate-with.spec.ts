/**
 * Regenerating a reply with another model — the half only a browser can prove.
 *
 * The unit suites say what the menu lists and what `aparte-retry` carries
 * (`regenerate-with.test.ts`, `retry-on-another-model.test.ts`). jsdom has no top layer and no
 * layout, so it cannot say that the menu shows beside the reply rather than clipped inside it,
 * that a person reaches a model from the keyboard, or that the model asked for is the one the
 * request names. The example site calls `setupRegenerateWith()` with a local server.
 */

import { test, expect } from '@playwright/test';
import { installLlmMock, MOCK_REPLY_MARK, type LlmMock } from '../helpers/mock-llm.js';
import { collectPageErrors } from '../helpers/actions.js';
import { ChatPage } from '../helpers/chat.js';

const MODELS = [
    { id: 'model-one', name: 'Model One', context_length: 8192 },
    { id: 'model-two', name: 'Model Two', context_length: 8192 },
];

let mock: LlmMock;
test.beforeEach(async ({ page }) => {
    mock = await installLlmMock(page, { models: MODELS });
});

test('a model chosen in the menu writes the reply again, on that model', async ({ page }) => {
    const errors = collectPageErrors(page);
    const chat = new ChatPage(page);
    await page.goto('/');
    await chat.sendAndSettle('Hello', { expect: MOCK_REPLY_MARK });
    const first = mock.lastChatRequest()?.['model'];

    const action = chat.lastReply.locator('.aparte-action-btn[data-action="custom:regenerate-with"]');
    await action.focus();
    await page.keyboard.press('Enter');
    const menu = page.locator('.aparte-regenerate-menu[role="menu"]');
    await expect(menu).toBeVisible();
    const items = menu.locator('[role="menuitem"]');
    await expect(items.first()).toBeFocused();
    // Drawn whole, in the window, not clipped by the bubble it opened from.
    const box = (await menu.boundingBox())!;
    const viewport = page.viewportSize()!;
    expect(box.y).toBeGreaterThanOrEqual(0);
    expect(box.y + box.height).toBeLessThanOrEqual(viewport.height);

    const other = first === 'model-two' ? 'model-one' : 'model-two';
    await items.filter({ hasText: other === 'model-two' ? 'Model Two' : 'Model One' }).first().click();
    await expect(menu).toBeHidden();
    await expect.poll(() => mock.lastChatRequest()?.['model'], { timeout: 10_000 }).toBe(other);
    // A second reply beside the first, as Regenerate gives.
    await expect(chat.lastReply.locator('.aparte-branch-picker')).toBeVisible();
    expect(errors, `uncaught page errors:\n${errors.join('\n')}`).toEqual([]);
});

test('Escape closes the menu and gives the focus back to the action', async ({ page }) => {
    const chat = new ChatPage(page);
    await page.goto('/');
    await chat.sendAndSettle('Hello', { expect: MOCK_REPLY_MARK });

    const action = chat.lastReply.locator('.aparte-action-btn[data-action="custom:regenerate-with"]');
    await action.click();
    const menu = page.locator('.aparte-regenerate-menu[role="menu"]');
    await expect(menu.locator('[role="menuitem"]').first()).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(menu).toBeHidden();
    await expect(action).toBeFocused();
});
