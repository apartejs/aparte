/**
 * One key does one thing.
 *
 * Escape closes what is open in the chat, and leaves open the window the app put the chat in. Our
 * parts said the key was taken with `preventDefault()`; the dialogs of several UI kits listen on
 * the document and do not look at it, so one press closed both. The page here is such a window: it
 * closes on any Escape that reaches the document.
 *
 * An arrow moves inside a group of options and stays there. The browser sends a `click` with the
 * arrow that selects a radio, which jsdom does not: hence a browser.
 */
import { test, expect, type Page } from '@playwright/test';
import { collectPageErrors } from '../helpers/actions.js';

/** Put `html` in an app's window that closes on every Escape the document hears. */
async function windowWith(page: Page, html: string): Promise<void> {
    await page.goto('/');
    await page.evaluate((inside) => {
        const app = document.createElement('div');
        app.id = 'app-window';
        app.setAttribute('role', 'dialog');
        app.style.cssText = 'position:fixed;inset:16px;z-index:60;overflow:auto;background:var(--aparte-surface-1)';
        app.innerHTML = inside;
        document.body.append(app);
        document.addEventListener('keydown', (event) => { if (event.key === 'Escape') app.style.display = 'none'; });
    }, html);
}
const appWindow = (page: Page) => page.locator('#app-window');

/** Ask `schema` in the window's own chat. */
async function ask(page: Page, schema: Record<string, unknown>): Promise<void> {
    await windowWith(page, `
        <aparte-chat id="asked"><aparte-chat-viewport></aparte-chat-viewport>
            <aparte-composer target="asked"><div class="aparte-composer-shell"><div class="aparte-composer-row">
                <aparte-composer-input></aparte-composer-input><aparte-composer-send></aparte-composer-send>
            </div></div></aparte-composer>
            <aparte-elicitation target="asked"></aparte-elicitation>
        </aparte-chat>`);
    await page.evaluate((asked) => {
        type Config = { requestUserInput(request: unknown): Promise<unknown> };
        const config = (window as unknown as Record<symbol, Config>)[Symbol.for('aparte.globalConfig.2')]!;
        void config.requestUserInput({ message: 'Which one?', schema: asked, target: document.getElementById('asked') });
    }, schema);
    await expect(appWindow(page).locator('.aparte-elic-panel')).toBeVisible();
}

test.describe('Escape closes one thing', () => {
    test("a conversation's menu, then its new name", async ({ page }) => {
        const errors = collectPageErrors(page);
        await windowWith(page, '<aparte-conversation-list id="rows"></aparte-conversation-list>');
        await page.evaluate(() => {
            (document.getElementById('rows') as HTMLElement & { conversations: unknown }).conversations = [{ id: 'one', title: 'First plan', updatedAt: Date.now() }];
        });
        const row = appWindow(page).locator('[data-conv-id="one"]');
        const more = appWindow(page).locator('[aria-haspopup="menu"]').first();
        await row.hover();
        await more.click();
        const menu = page.locator('.aparte-conv-menu');
        await expect(menu).toBeVisible();
        await page.keyboard.press('Escape');
        await expect(menu).toBeHidden();
        await expect(appWindow(page)).toBeVisible();

        await more.click();
        await menu.locator('[data-menu-action="rename"]').click();
        const field = appWindow(page).locator('[data-rename-id] input');
        await expect(field).toBeFocused();
        await page.keyboard.press('Escape');
        await expect(field).toHaveCount(0);
        await expect(appWindow(page)).toBeVisible();

        await page.keyboard.press('Escape');
        await expect(appWindow(page)).toBeHidden();
        expect(errors, 'no uncaught page errors').toEqual([]);
    });

    test('a message being edited', async ({ page }) => {
        await windowWith(page, '<aparte-chat-bubble id="mine" message-id="m1" data-role="user" content="My question"></aparte-chat-bubble>');
        await page.evaluate(() => {
            type Config = { setBubbleActions(actions: unknown): void };
            (window as unknown as Record<symbol, Config>)[Symbol.for('aparte.globalConfig.2')]!.setBubbleActions({ edit: true });
        });
        await appWindow(page).locator('#mine').hover();
        await appWindow(page).locator('[data-action="edit"]').click();
        const editor = appWindow(page).locator('aparte-composer-input');
        await expect(editor).toBeVisible();
        await page.keyboard.press('Escape');
        await expect(editor).toHaveCount(0);
        await expect(appWindow(page)).toBeVisible();
        await page.keyboard.press('Escape');
        await expect(appWindow(page)).toBeHidden();
    });

    test('a select', async ({ page }) => {
        await windowWith(page, `<aparte-select id="pick"><aparte-option value="a">A</aparte-option><aparte-option value="b">B</aparte-option></aparte-select>`);
        await appWindow(page).locator('#pick [aria-haspopup="listbox"]').click();
        const list = page.locator('[role="listbox"]:visible');
        await expect(list).toHaveCount(1);
        await page.keyboard.press('Escape');
        await expect(list).toHaveCount(0);
        await expect(appWindow(page)).toBeVisible();
        await page.keyboard.press('Escape');
        await expect(appWindow(page)).toBeHidden();
    });

    test('a question', async ({ page }) => {
        await ask(page, { type: 'enum', options: [{ value: 'a' }, { value: 'b' }] });
        const panel = appWindow(page).locator('.aparte-elic-panel');
        await panel.getByRole('button', { name: 'a', exact: true }).focus();
        await page.keyboard.press('Escape');
        await expect(panel).toHaveCount(0);
        await expect(appWindow(page)).toBeVisible();
        await page.keyboard.press('Escape');
        await expect(appWindow(page)).toBeHidden();
    });
});

test.describe('"Other…" takes the focus only when it is chosen', () => {
    const answer = (page: Page, name: string) => appWindow(page).getByRole('radio', { name, exact: true }).or(appWindow(page).getByRole('checkbox', { name, exact: true }));
    const other = (page: Page) => answer(page, 'Other…');
    const field = (page: Page) => appWindow(page).getByRole('textbox', { name: 'Custom answer' });

    test('an arrow that lands on it opens the field and stays in the group', async ({ page }) => {
        await ask(page, { type: 'enum', options: [{ value: 'a' }, { value: 'b' }], default: 'b', allowOther: true });
        await answer(page, 'b').focus();
        await page.keyboard.press('ArrowDown');
        await expect(other(page)).toBeChecked();
        await expect(field(page)).toBeVisible();
        await expect(other(page)).toBeFocused();
        // Chosen with the mouse, it does take the focus.
        await answer(page, 'a').click();
        await other(page).click();
        await expect(field(page)).toBeFocused();
    });

    test('ticking another box leaves the focus on that box', async ({ page }) => {
        await ask(page, { type: 'enum', options: [{ value: 'a' }, { value: 'b' }], multiple: true, allowOther: true });
        await other(page).focus();
        await page.keyboard.press('Space');
        await expect(field(page)).toBeFocused();
        const box = answer(page, 'a');
        await box.focus();
        await page.keyboard.press('Space');
        await expect(box).toBeChecked();
        await expect(field(page)).toBeVisible();
        await expect(box).toBeFocused();
    });
});
