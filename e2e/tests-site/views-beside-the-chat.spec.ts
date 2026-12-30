/**
 * The views beside the Agent's chat, as somebody who knows them from elsewhere plays them: nothing is
 * open, they open two terminals and type, follow the address to the page, and watch the agent mend it.
 *
 * Nothing here is recited: the page and the tests are built from the files, so 60 minutes become 90
 * because the agent changed one line.
 */
import { expect, test, type Page } from '@playwright/test';

test.beforeEach(({ page }) => page.route(/analytics\./, (route) => route.abort()));

const AGENT = '/templates/agent-workshop/';
const views = (page: Page) => page.locator('aparte-views');
const toggle = (page: Page) => page.locator('[data-aparte-views-toggle]');
const tabs = (page: Page) => page.locator('.aparte-views__name button');
const shell = (page: Page) => page.locator('aparte-shell').filter({ visible: true });
/** The report of the timesheet, on the page the browser shows. */
const report = (page: Page) => page.frameLocator('aparte-browser iframe').locator('li', { hasText: 'Quarterly report' });

/** Type a line in the terminal on screen: the focus is in it already. */
async function type(page: Page, line: string): Promise<void> {
    await expect(shell(page).getByRole('textbox')).toBeFocused();
    await page.keyboard.type(line);
    await page.keyboard.press('Enter');
}
async function open(page: Page, kind: string): Promise<void> {
    await page.getByRole('button', { name: 'Open a view' }).click();
    await page.getByRole('menuitem', { name: kind }).click();
}

test('two terminals, the page and the agent, on the same files', async ({ page }) => {
    await page.goto(AGENT);
    await expect(page.getByRole('button', { name: 'Fix issue #42' })).toBeVisible();
    // Nothing is open. The button shows the list of what can be.
    await expect(views(page)).toBeHidden();
    await toggle(page).click();
    await expect(views(page).locator('.aparte-views__none button')).toHaveText([/Changes/, /Browser/, /Files/, /Terminal/]);

    await views(page).locator('.aparte-views__none').getByRole('button', { name: 'Terminal' }).click();
    await type(page, 'pnpm test');
    await expect(shell(page)).toContainText('1 failed | 10 passed (11)');
    await open(page, 'Terminal');
    await expect(tabs(page)).toHaveText(['Terminal', 'Terminal 2']);
    await type(page, 'pnpm dev');
    await shell(page).getByRole('link', { name: 'http://localhost:5173/' }).click();
    await expect(tabs(page)).toHaveText(['Terminal', 'Terminal 2', 'Timesheet']);
    await expect(report(page)).toContainText('60 min');

    // The agent mends it. Its commands stay in the chat, and the change it makes waits behind the page.
    await page.getByRole('button', { name: 'Fix issue #42' }).click();
    const question = page.locator('.aparte-elic-panel');
    await question.getByRole('button', { name: 'Allow in this conversation' }).click();
    await question.getByRole('button', { name: 'Allow', exact: true }).click();
    await expect(report(page)).toContainText('90 min', { timeout: 20_000 });
    await expect(page.locator('aparte-chat-bubble').last()).toContainText('Closes #42', { timeout: 30_000 });
    await expect(tabs(page)).toHaveText(['Terminal', 'Terminal 2', 'Timesheet', /Changes/]);
    await expect(page.locator('.aparte-views__tab[data-shown]')).toContainText('Timesheet');
    await expect(page.locator('.aparte-views__tab', { hasText: 'Changes' })).toHaveAttribute('data-mark', 'new');

    // The first terminal is where it was left, and its tests pass now.
    await tabs(page).filter({ hasText: /^Terminal$/ }).click();
    await expect(shell(page)).toContainText('1 failed | 10 passed (11)');
    await type(page, 'pnpm test');
    await expect(shell(page)).toContainText('11 passed (11)');

    // The server stops with its terminal, and the page says so.
    await page.getByRole('button', { name: 'Close Terminal 2' }).click();
    await tabs(page).filter({ hasText: 'Timesheet' }).click();
    await expect(page.locator('aparte-browser')).toContainText('Nothing answers at localhost:5173');
});

test('a line of the chat opens where it belongs, and goes back to a tab that is there', async ({ page }) => {
    await page.goto(AGENT);
    await page.getByRole('button', { name: 'Explain the parser' }).click();
    const last = page.locator('aparte-chat-bubble').last();
    await expect(last).toContainText('RangeError', { timeout: 20_000 });
    await expect(views(page)).toBeHidden();
    // Once it has answered, what it did folds behind one line.
    await last.getByText(/^Worked/).click();
    const line = last.getByRole('button', { name: 'Open in Files' });
    await line.click();
    await expect(tabs(page)).toHaveText(['parse.js']);
    await expect(views(page)).toContainText('src/parse.js');
    await open(page, 'Files');
    await line.click();
    await expect(tabs(page)).toHaveText(['parse.js', 'Files']);
    await expect(page.locator('.aparte-views__tab[data-shown]')).toContainText('parse.js');
});

test('the shortcuts show a view and hide the pane, and the last cross gives the room back', async ({ page }) => {
    await page.goto(AGENT);
    await expect(page.getByRole('button', { name: 'Fix issue #42' })).toBeVisible();
    await page.keyboard.press('Control+Backquote');
    await type(page, 'cd src');
    await expect(shell(page)).toContainText('~/spanwise/src');
    await page.keyboard.press('Control+Backquote');
    await expect(views(page)).toBeHidden();
    await page.keyboard.press('Control+Backquote');
    // Hidden, not closed: it is in the folder it was in.
    await type(page, 'ls');
    await expect(shell(page)).toContainText('parse.js');
    await expect(tabs(page)).toHaveCount(1);
    await page.getByRole('button', { name: 'Close Terminal' }).click();
    await expect(views(page)).toBeHidden();
    await expect(toggle(page)).toBeFocused();
});
