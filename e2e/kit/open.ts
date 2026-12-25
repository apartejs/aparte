/** The real chat of a kit app (`realchat.ts`), for a spec that looks at it. */
import type { Locator, Page } from '@playwright/test';
import type {} from './realchat';

/** Opens the chat with `messages` messages. `query`: `dark` for the app's dark theme, `kit=native` to take its kit away. */
export async function openChat(page: Page, query = '', messages = 6): Promise<void> {
    page.setDefaultTimeout(15_000);
    page.setDefaultNavigationTimeout(30_000);
    await page.goto(query ? `/?${query}` : '/');
    await page.waitForFunction(() => document.documentElement.dataset['realchat'] === 'ready');
    await page.evaluate(async (n) => { await window.realchat.load(n); }, messages);
}

/** The menu of a conversation: `Conversation 4` is the row `c3`. */
export async function openRowMenu(page: Page, id: string): Promise<void> {
    const row = page.locator(`[data-conv-id="${id}"]`);
    await row.scrollIntoViewIfNeeded();
    await row.hover();
    await row.locator('[data-aparte-part="trigger"]').first().click();
    await page.getByRole('menu').first().waitFor();
}

/** The question "Delete?" of a conversation, once it holds the focus. */
export async function askToDelete(page: Page, id: string): Promise<void> {
    await openRowMenu(page, id);
    await page.getByRole('menuitem', { name: /^Delete/ }).click();
    await page.getByRole('alertdialog').waitFor();
    await page.waitForFunction(() => !!document.activeElement?.closest('[role=alertdialog]'));
}

/** The list of models, open: `null` when it is the browser's own `<select>`, which opens out of the page. */
export async function openModels(page: Page): Promise<Locator | null> {
    const picker = page.locator('aparte-model-selector [data-aparte-part="trigger"]').first();
    if (await picker.evaluate((el) => el.tagName === 'SELECT')) return null;
    await picker.click();
    const list = page.getByRole('listbox').first();
    await list.waitFor();
    return list;
}
