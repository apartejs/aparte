import { expect, test } from '@playwright/test';

/**
 * On an app that installed its kit as a reader does, and nowhere else (`e2e/kits/install.mjs`): what the reader changed in
 * their own button is what the chat wears, and nothing was drawn by the browser for want of a component.
 */
test.skip(!process.env['KIT_URL'], 'for an installed app: node e2e/kits/install.mjs');

/** The class `install.mjs` writes in the button of the app before it installs the kit. */
const MARK = 'decoration-dashed';

test('[app] the chat wears the button of the app, as its owner changed it', async ({ page }) => {
    test.skip(['kit-next', 'kit-material'].includes(test.info().project.name.replace(/-(firefox|webkit)$/, '')), 'no button of the app was changed there');
    await page.goto('/');
    await expect(page.locator('aparte-composer-send button')).toHaveClass(new RegExp(MARK));
});

test('[app] a page rendered by a server wakes up with the kit, without a word in the console', async ({ page }) => {
    test.skip(!test.info().project.name.startsWith('kit-next'), 'the page of the Next app');
    const said: string[] = [];
    page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) said.push(m.text()); });
    page.on('pageerror', (e) => said.push(e.message));
    await page.goto('/');
    await expect(page.locator('main')).toHaveAttribute('data-kit', /object|function/);
    const send = page.locator('aparte-composer-send button');
    await expect(send, 'the button of shadcn').toHaveAttribute('data-slot', 'button');
    await page.getByRole('textbox', { name: 'Type a message...' }).fill('Hello');
    await send.click();
    await expect(page.getByRole('article', { name: 'Assistant response' })).toContainText('Hello.');
    expect(said).toEqual([]);
});
