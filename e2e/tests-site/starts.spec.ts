/**
 * The two apps to start from, « Chat » and « Agent », as a visitor plays them.
 *
 * The Agent works through what goes wrong in a real run: its tests fail, which the model reads, and
 * its model's server lets go once in the middle (`?outage`), which the client asks again. The person
 * says yes to a command for the whole conversation, and is not asked about it twice.
 */
import { expect, test, type Page } from '@playwright/test';

test.beforeEach(({ page }) => page.route(/analytics\./, (route) => route.abort()));

const question = (page: Page) => page.locator('.aparte-elic-panel');
const commands = (page: Page): Promise<string[]> => page.locator('aparte-chat .aparte-terminal-run').evaluateAll((runs) =>
    runs.map((run) => `${run.querySelector('.aparte-terminal-command')?.textContent} ${run.getAttribute('data-status')}`));

test('the Agent finishes its work through a failure, a server that lets go, and one yes for two runs', async ({ page }) => {
    await page.goto('/templates/agent-workshop/?outage');
    await page.getByRole('button', { name: 'Fix issue #42' }).click();

    // The first run of the tests is asked about, and allowed for the conversation.
    await expect(question(page).locator('.aparte-elic-message')).toHaveText('Allow this command?');
    await expect(question(page)).toContainText('pnpm test tests/parse.test.js');
    await question(page).getByRole('button', { name: 'Allow in this conversation' }).click();
    // It runs in the agent's own terminal: under its line, and beside the chat when somebody asks.
    const views = page.locator('aparte-views');
    const toggle = page.locator('[data-aparte-views-toggle]');
    await expect.poll(() => commands(page)).toEqual(['pnpm test tests/parse.test.js failed']);
    await expect(toggle).not.toHaveAttribute('data-mark', /./);
    await expect(views).toBeHidden();
    await page.getByRole('button', { name: 'Open in Agent’s terminal' }).click();
    await expect(views.locator('aparte-terminal')).toContainText('AssertionError: expected 3600000 to be 5400000');

    // The edit is asked about with the change it would make.
    await expect(question(page).locator('aparte-diff')).toContainText('Number(amount)');
    await question(page).getByRole('button', { name: 'Allow', exact: true }).click();

    // The server lets go here, and the work goes on. The same command is not asked about again.
    await expect(page.locator('aparte-chat-bubble').last()).toContainText('It closes #42', { timeout: 30_000 });
    expect(await commands(page)).toEqual(['pnpm test tests/parse.test.js failed', 'pnpm test tests/parse.test.js done']);
    await expect(page.locator('.aparte-segment-error')).toHaveCount(0);

    // Another task starts from the branch as it was, with nothing allowed and nothing in the terminal.
    await page.getByRole('button', { name: 'New task' }).click();
    await expect.poll(() => commands(page)).toEqual([]);
    await expect(page.getByRole('button', { name: 'Fix issue #42' })).toBeVisible();
    await expect(views).toBeHidden();
    await expect(views.locator('.aparte-views__tab')).toHaveCount(0);
});

test('on a phone the Agent keeps its commands under their lines, and its views one press away', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 740 });
    await page.goto('/templates/agent-workshop/');
    await page.getByRole('button', { name: 'Run the tests' }).click();
    await question(page).getByRole('button', { name: 'Allow', exact: true }).click();
    const last = page.locator('aparte-chat-bubble').last();
    await expect(last).toContainText('One test of 11 fails');
    await expect(last.locator('.aparte-terminal-run')).toContainText('1 failed');
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
    await last.getByRole('button', { name: 'Open in Agent’s terminal' }).click();
    await expect(page.locator('aparte-views aparte-terminal')).toBeVisible();
    await expect(page.locator('aparte-views aparte-terminal')).toContainText('1 failed');
    await page.getByRole('button', { name: 'Back to the chat' }).click();
    await expect(last).toBeVisible();
});

test('the Chat answers a question on the side, which the conversation never hears of', async ({ page }) => {
    await page.goto('/templates/assistant/');
    const main = page.locator('#assistant-chat');
    await expect(main).toContainText('Highlands');
    const before = await main.locator('aparte-chat-bubble').count();

    await page.getByRole('button', { name: 'Ask on the side' }).click();
    const side = page.getByRole('dialog', { name: 'On the side' });
    await expect(side).toBeVisible();
    await expect(side.locator('aparte-chat-bubble').filter({ visible: true })).toHaveCount(0);
    await side.getByRole('button', { name: 'How is the change worked out?' }).click();
    await expect(side).toContainText('38,450');
    await expect(side.locator('aparte-chat-bubble').filter({ visible: true })).toHaveCount(2);

    await side.getByRole('button', { name: 'Close' }).click();
    await expect(side).toBeHidden();
    await expect(main.locator('aparte-chat-bubble')).toHaveCount(before);
    await expect(main).not.toContainText('worked out');
    // Opened again, it starts again from the conversation.
    await page.getByRole('button', { name: 'Ask on the side' }).click();
    await expect(side.locator('aparte-chat-bubble').filter({ visible: true })).toHaveCount(0);
});
