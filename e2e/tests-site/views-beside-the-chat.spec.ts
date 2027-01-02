/**
 * The views beside the Agent's chat, as somebody who knows them from elsewhere plays them: nothing is
 * open, they open two terminals and type, follow the address to the page, and watch the agent mend it.
 *
 * Nothing here is recited: the page and the tests are built from the files, so 60 minutes become 90
 * because the agent changed one line, and its mouse types and clicks in the page for real.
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
    await expect(page.locator('aparte-chat-bubble').last()).toContainText('It closes #42', { timeout: 30_000 });
    await expect(tabs(page)).toHaveText(['Terminal', 'Terminal 2', 'Timesheet', /Changes/, 'Agent’s browser']);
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
    await expect(page.locator('aparte-browser').filter({ visible: true })).toContainText('Nothing answers at localhost:5173');
});

/** From the first question to the change the agent asks to make. */
async function askToFix(page: Page): Promise<void> {
    await page.goto(AGENT);
    await page.getByRole('button', { name: 'Fix issue #42' }).click();
    await page.locator('.aparte-elic-panel').getByRole('button', { name: 'Allow in this conversation' }).click();
}

test('the agent tries the page itself: its mouse types and clicks, and the page answers', async ({ page }) => {
    await askToFix(page);
    await page.locator('.aparte-elic-panel').getByRole('button', { name: 'Allow', exact: true }).click();
    // Nobody is taken there: the button says it.
    await expect(page.locator('[data-aparte-views-mark]')).toHaveText('New: Agent’s browser', { timeout: 20_000 });
    await expect(views(page)).toBeHidden();
    await page.getByRole('button', { name: 'Open in Agent’s browser' }).click();
    const browser = views(page).locator('aparte-browser');
    await expect(browser.locator('.aparte-browser__pointer')).toBeVisible();
    await expect(browser.frameLocator('iframe').locator('li', { hasText: 'Reply to #42' })).toContainText('90 min', { timeout: 15_000 });
    // Done: the mouse leaves, what it did stays, and the message box never lost the focus to the page.
    await expect(browser.locator('.aparte-browser__pointer')).toHaveCount(0);
    await expect(page.locator('aparte-chat-bubble').last()).toContainText('It closes #42', { timeout: 20_000 });
    await expect(browser.frameLocator('iframe').locator('output')).toHaveText('4h 55m');
});

test('a change is allowed, commented and taken back where it is drawn, and the page follows', async ({ page }) => {
    await askToFix(page);
    // The change waits, and the question has the focus: Files says so, and Changes has the two answers.
    await expect(page.locator('.aparte-elic-panel').getByRole('button', { name: 'Allow', exact: true })).toBeVisible({ timeout: 20_000 });
    await page.keyboard.press('Control+Shift+F');
    await expect(page.getByRole('treeitem', { name: /^parse\.js.*a change waits for your yes/ })).toBeFocused();
    await page.getByRole('button', { name: 'Open in Changes' }).click();
    const asked = views(page).getByRole('region', { name: 'A change that waits for your yes' });
    await expect(asked).toContainText('Number(amount)');
    await asked.getByRole('button', { name: 'Allow', exact: true }).click();
    await expect(asked).toBeHidden();
    await expect(page.locator('.aparte-elic-panel')).toHaveCount(0);
    await expect(page.locator('aparte-chat-bubble').last()).toContainText('It closes #42', { timeout: 30_000 });

    // A comment from the plus of the line under the pointer, and the review goes as one message.
    const diff = views(page).locator('aparte-diff').filter({ visible: true });
    const line = diff.locator('.aparte-diff-line[data-kind="add"]');
    await line.hover();
    const plus = await line.locator('button').evaluate((el) => { const css = getComputedStyle(el, '::after'); const box = el.getBoundingClientRect(); return { says: css.content, x: box.right + 10, y: box.top + box.height / 2 }; });
    expect(plus.says).toContain('+');
    await page.mouse.click(plus.x, plus.y);
    await page.keyboard.type('Why not parseFloat?');
    await diff.getByRole('button', { name: 'Comment', exact: true }).click();
    await views(page).getByRole('button', { name: 'Send review' }).click();
    await expect(page.locator('aparte-chat-bubble').last()).toContainText('parseFloat would read 1.5h too', { timeout: 20_000 });

    // Taken back: the page is wrong again, and nothing is left to look at.
    await open(page, 'Browser');
    await views(page).getByRole('button', { name: /localhost:5173/ }).click();
    await expect(page.locator('aparte-views iframe[title="Timesheet"]').filter({ visible: true }).contentFrame().locator('li', { hasText: 'Quarterly report' })).toContainText('90 min');
    await tabs(page).filter({ hasText: 'Changes' }).click();
    await diff.getByRole('button', { name: /^Revert/ }).click();
    await expect(views(page)).toContainText('No changes yet');
    await tabs(page).filter({ hasText: 'Timesheet' }).click();
    await expect(page.locator('aparte-views iframe[title="Timesheet"]').filter({ visible: true }).contentFrame().locator('li', { hasText: 'Quarterly report' })).toContainText('60 min');
});

test('a comment not sent yet keeps Changes open, and is still there once its change is taken back', async ({ page }) => {
    await askToFix(page);
    await page.locator('.aparte-elic-panel').getByRole('button', { name: 'Allow', exact: true }).click();
    await expect(page.locator('aparte-chat-bubble').last()).toContainText('It closes #42', { timeout: 30_000 });
    await page.keyboard.press('Control+Shift+D');
    const comment = async (text: string): Promise<void> => {
        const diff = views(page).locator('aparte-diff').filter({ visible: true });
        await diff.locator('.aparte-diff-line[data-kind="add"] button').first().click();
        await page.keyboard.type(text);
        await diff.getByRole('button', { name: 'Comment', exact: true }).click();
    };
    await comment('Why not parseFloat?');

    // Its cross, from another tab: it stays, comes to the front, and says what would be lost.
    const changes = tabs(page).filter({ hasText: 'Changes' });
    await tabs(page).filter({ hasText: 'Agent’s browser' }).click();
    await page.getByRole('button', { name: 'Close Changes' }).click();
    await expect(page.locator('.aparte-views__tab[data-shown]')).toContainText('Changes');
    await expect(views(page).getByText('Still open: 1 comment not sent.')).toBeVisible();

    // Its change is taken back: the comment is read, and can still go.
    await views(page).getByRole('button', { name: /^Revert/ }).click();
    await expect(views(page).getByRole('listitem')).toContainText('Why not parseFloat?');
    await expect(views(page).getByText('No changes yet')).toBeHidden();
    await views(page).getByRole('button', { name: 'Discard and close' }).click();
    await expect(changes).toHaveCount(0);

    // With nothing left to send, it closes at once.
    await page.keyboard.press('Control+Shift+D');
    await expect(views(page).getByText('No changes yet')).toBeVisible();
    await page.getByRole('button', { name: 'Close Changes' }).click();
    await expect(changes).toHaveCount(0);
});

test('Stop is heard before the word is typed to its end: the agent does no more in the page', async ({ page }) => {
    await askToFix(page);
    await page.locator('.aparte-elic-panel').getByRole('button', { name: 'Allow', exact: true }).click();
    await page.getByRole('button', { name: 'Open in Agent’s browser' }).click({ timeout: 20_000 });
    const browser = views(page).locator('aparte-browser');
    // Its mouse says what it is about to type, a moment before it does.
    const about = browser.locator('.aparte-browser__pointer', { hasText: /^Type / });
    await expect(about).toBeVisible({ timeout: 20_000 });
    const word = (await about.innerText()).replace(/^Type /, '');
    await page.getByRole('button', { name: /^Stop/ }).click();
    await expect(browser.locator('.aparte-browser__pointer')).toHaveCount(0);
    await page.waitForTimeout(1500);
    // The two fields it fills, after those of the list.
    const typed = await browser.frameLocator('iframe').locator('input').evaluateAll((all) => all.slice(-2).map((one) => (one as HTMLInputElement).value));
    expect(typed).not.toContain(word);
});

test('the tree of the files is walked with the keyboard, and the reader keeps their place', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 520 });
    await page.goto(AGENT);
    await expect(page.getByRole('button', { name: 'Fix issue #42' })).toBeVisible();
    await page.keyboard.press('Control+Shift+F');
    const node = (name: string) => page.getByRole('treeitem', { name, exact: true });
    await expect(node('parse.js')).toBeFocused();
    await page.keyboard.press('ArrowLeft');
    await expect(page.getByRole('treeitem', { name: /^src/ })).toBeFocused();
    await page.keyboard.press('ArrowLeft');
    await expect(node('parse.js')).toBeHidden();
    await page.keyboard.press('ArrowDown');
    await expect(page.getByRole('treeitem', { name: /^tests/ })).toBeFocused();
    await page.keyboard.press('s');
    await expect(node('style.css')).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(tabs(page)).toHaveText(['style.css']);
    const code = views(page).getByRole('region', { name: 'The text of style.css' });
    await expect(code).toContainText('--lead');
    // Another file changes: this one does not move.
    await code.evaluate((el) => { el.scrollTop = 300; });
    await page.getByRole('button', { name: 'Fix issue #42' }).click();
    const question = page.locator('.aparte-elic-panel');
    await question.getByRole('button', { name: 'Allow in this conversation' }).click();
    await question.getByRole('button', { name: 'Allow', exact: true }).click();
    await expect(page.locator('aparte-chat-bubble').last()).toContainText('It closes #42', { timeout: 30_000 });
    expect(await code.evaluate((el) => el.scrollTop)).toBe(300);
});

test('what the conversation holds is in the list: its document, its sub-agents, its plan', async ({ page }) => {
    await page.goto(AGENT);
    await page.getByRole('button', { name: 'Investigate with sub-agents' }).click();
    const question = page.locator('.aparte-elic-panel');
    await question.getByRole('button', { name: 'Allow in this conversation' }).click({ timeout: 20_000 });
    await question.getByRole('button', { name: 'Allow', exact: true }).click({ timeout: 20_000 });
    await question.getByRole('button', { name: 'Allow in this conversation' }).click({ timeout: 20_000 });
    await expect(page.locator('aparte-chat-bubble').last()).toContainText('It closes #42', { timeout: 30_000 });
    // A document is one line in the chat, and is read beside it.
    await page.locator('aparte-chat-bubble').last().locator('.aparte-segment-artifact-card').getByRole('button', { name: /^Open/ }).click();
    await expect(views(page).getByRole('heading', { name: 'Keep the fraction of a decimal amount' })).toBeVisible();
    await expect(views(page).getByRole('button', { name: 'Close', exact: true })).toHaveCount(0);
    await page.getByRole('button', { name: 'Open a view' }).click();
    await expect(page.getByRole('menuitem')).toHaveText([/Changes/, /Browser/, /Files/, /Terminal/, 'Pull request', 'Parser reader', 'Caller search', 'Test runner', 'Plan']);
    await page.getByRole('menuitem', { name: 'Caller search' }).click();
    await expect(views(page).locator('aparte-subagent-view')).toContainText('one caller');
    await open(page, 'Plan');
    await expect(views(page).locator('.agent-workshop__plan')).toContainText('5 of 5 done');
    // Another task has none of it.
    await page.getByRole('button', { name: 'New task' }).click();
    await toggle(page).click();
    await expect(views(page).getByText('What goes beside the chat?')).toBeVisible();
    await expect(views(page).getByText('In this conversation')).toBeHidden();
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
