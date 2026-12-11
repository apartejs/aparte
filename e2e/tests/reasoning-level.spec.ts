/**
 * The reasoning picker in a real example, against the mock model API: the example declares
 * gpt-oss's three levels on its Ollama provider and nothing on LM Studio's. A level picked on
 * Ollama's gpt-oss reaches the request as `reasoning_effort`; the same model id on LM Studio
 * shows no picker and sends no level, even after one was picked elsewhere.
 */
import { test, expect } from '@playwright/test';
import { installLlmMock, MOCK_REPLY_MARK, type LlmMock } from '../helpers/mock-llm.js';
import { collectPageErrors } from '../helpers/actions.js';
import { ChatPage } from '../helpers/chat.js';

let mock: LlmMock;
test.beforeEach(async ({ page }) => {
    mock = await installLlmMock(page, { models: [{ id: 'gpt-oss:20b', name: 'gpt-oss 20B', context_length: 8192 }] });
});

async function pickHigh(page: import('@playwright/test').Page): Promise<void> {
    const picker = page.locator('aparte-reasoning-selector').first();
    const trigger = picker.locator('.aparte-select-trigger').first();
    // What the model runs at with nothing sent, until a level is picked.
    await expect(trigger).toContainText('Medium');
    await trigger.click();
    await picker.locator('aparte-option', { hasText: 'High' }).click();
    await expect(trigger).toContainText('High');
}

test('a level picked for a model that declares it reaches the request', async ({ page }) => {
    const errors = collectPageErrors(page);
    const chat = new ChatPage(page);
    await page.goto('/');
    await chat.waitUngated();

    await chat.sendAndSettle('Answer quickly', { expect: MOCK_REPLY_MARK });
    expect(mock.lastChatRequest(), 'nothing picked: the model runs at its own default').not.toHaveProperty('reasoning_effort');

    await pickHigh(page);
    await chat.sendAndSettle('Think it through', { expect: MOCK_REPLY_MARK });
    expect(mock.lastChatRequest()?.['reasoning_effort']).toBe('high');
    expect(errors, `uncaught page errors:\n${errors.join('\n')}`).toEqual([]);
});

test('a model that declares no level shows no picker and is sent none', async ({ page }) => {
    const chat = new ChatPage(page);
    await page.goto('/');
    await chat.waitUngated();
    await pickHigh(page);

    const group = await chat.openModelList('LM Studio');
    await group.locator('aparte-option', { hasText: 'gpt-oss' }).first().click();
    await expect(page.locator('aparte-reasoning-selector').first()).toBeHidden();

    await chat.sendAndSettle('Same model, another server', { expect: MOCK_REPLY_MARK });
    expect(mock.lastChatRequest()?.['model']).toBe('gpt-oss:20b');
    expect(mock.lastChatRequest()).not.toHaveProperty('reasoning_effort');
});
