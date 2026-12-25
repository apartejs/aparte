/**
 * The commands an agent runs, on screen: `@aparte/plugin-terminal` on the scripted model
 * (`apps/examples/_shared/commands.ts`), under each tool's line and in a pane beside the chat.
 *
 * What a person sees: a command as it writes, the end of it followed until they scroll up; one that
 * failed opened by itself, with how it ended; and the pane, which holds the commands of the
 * conversation on screen and no others, through a new conversation and a reload. On vanilla and on
 * React: the reply is drawn by core in one and mirrored by the framework in the other.
 */
import { test, expect, type Locator, type Page } from '@playwright/test';
import { gatedViolations } from '../helpers/axe.js';
import { collectPageErrors } from '../helpers/actions.js';
import { ChatPage } from '../helpers/chat.js';

const PROMPT = 'Check the project from the terminal.';
const ANSWER = 'One test fails';

const pane = (page: Page): Locator => page.locator('.site-terminal-pane aparte-terminal');
/** The commands of the pane, each with how it is. */
const listed = (page: Page): Promise<string[]> => pane(page).locator('.aparte-terminal-run').evaluateAll((runs) =>
    runs.map((run) => `${run.querySelector('.aparte-terminal-command')?.textContent} ${run.getAttribute('data-status')}`));
/** The tool's row of a command, in the reply. */
const row = (chat: ChatPage, command: string): Locator => chat.lastReply.locator('.aparte-segment-tool-call').filter({ hasText: command });
const go = (page: Page): Promise<unknown> => page.evaluate(() => document.dispatchEvent(new Event('example-command-go')));
const toEnd = (box: Locator): Promise<number> => box.evaluate((el) => el.scrollHeight - el.scrollTop - el.clientHeight);

test('a command writes under its line and in the pane, and one that failed opens', async ({ page }) => {
    const errors = collectPageErrors(page);
    const chat = new ChatPage(page);
    await page.goto('/?scenario&terminal=hold');
    await expect(pane(page)).toContainText('No commands yet');
    await chat.send(PROMPT);

    // The build runs: half of it is written, in the pane and behind its line.
    await expect.poll(() => listed(page)).toEqual(['pnpm lint done', 'pnpm build running']);
    await expect(pane(page)).toContainText('src/unit-39.ts');
    const build = row(chat, 'pnpm build');
    await expect(build.locator('.aparte-terminal-run')).toBeHidden();
    await build.locator('summary').click();
    const box = build.locator('.aparte-terminal-output');
    await expect(box).toContainText('src/unit-39.ts');
    // Opened, it is at its end, and stays there as the command writes on.
    await expect.poll(() => toEnd(box)).toBeLessThan(2);
    const first = await box.locator('> div').first().elementHandle();
    await go(page);

    await expect(chat.lastReply).toContainText(ANSWER);
    await expect(box).toContainText('built in 1.24s');
    await expect.poll(() => toEnd(box)).toBeLessThan(2);
    // The same lines all along: nothing a person had picked in them was drawn again.
    expect(await first?.evaluate((line) => line.isConnected)).toBe(true);
    await expect.poll(() => listed(page)).toEqual(['pnpm lint done', 'pnpm build done', 'pnpm test failed']);

    // Closed, but for the one that failed: what it said is there without a click.
    await expect(row(chat, 'pnpm lint').locator('.aparte-terminal-run')).toBeHidden();
    const failed = row(chat, 'pnpm test');
    await expect(failed.locator('.aparte-terminal-run')).toBeVisible();
    await expect(failed.locator('summary')).toContainText('exit 1');
    await expect(failed.locator('.aparte-terminal-red')).toContainText(['❯', '1 failed', 'AssertionError']);
    expect(errors).toEqual([]);
});

test('scrolled up, it stays where the reader is', async ({ page }) => {
    const chat = new ChatPage(page);
    await page.goto('/?scenario&terminal=hold');
    await chat.send(PROMPT);
    await expect(pane(page)).toContainText('src/unit-39.ts');
    await expect.poll(() => toEnd(pane(page))).toBeLessThan(2);
    // By the wheel, as a person does.
    await pane(page).hover();
    await page.mouse.wheel(0, -4000);
    await expect.poll(() => pane(page).evaluate((el) => el.scrollTop)).toBe(0);
    await go(page);
    await expect(chat.lastReply).toContainText(ANSWER);
    await expect.poll(() => listed(page)).toHaveLength(3);
    expect(await pane(page).evaluate((el) => el.scrollTop)).toBe(0);
});

test('the pane holds the commands of the conversation on screen, through a new one and a reload', async ({ page }) => {
    const chat = new ChatPage(page);
    await page.goto('/?scenario&terminal&persist');
    await chat.send(PROMPT);
    await expect(chat.lastReply).toContainText(ANSWER);
    const three = ['pnpm lint done', 'pnpm build done', 'pnpm test failed'];
    await expect.poll(() => listed(page)).toEqual(three);

    await page.getByRole('button', { name: 'New chat' }).first().click();
    await expect.poll(() => listed(page)).toEqual([]);
    await expect(pane(page)).toContainText('No commands yet');

    const kept = page.locator('aparte-conversation-list .aparte-conv-item__select').filter({ hasText: 'Check the project' }).first();
    await kept.click();
    await expect.poll(() => listed(page)).toEqual(three);

    await page.reload();
    await kept.click();
    await expect.poll(() => listed(page)).toEqual(three);
    await expect(pane(page)).toContainText('AssertionError: expected 60 to be 90');
});

test('copies what a command wrote, without its colours', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'only Chromium lets a test read the clipboard');
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
    const chat = new ChatPage(page);
    await page.goto('/?scenario&terminal');
    await chat.send(PROMPT);
    await expect(chat.lastReply).toContainText(ANSWER);
    await pane(page).locator('.aparte-terminal-run').first().getByRole('button', { name: 'Copy' }).click();
    await expect(pane(page).getByRole('button', { name: 'Copied!' })).toBeVisible();
    // The clipboard of Windows ends its lines its own way.
    expect((await page.evaluate(() => navigator.clipboard.readText())).replaceAll('\r\n', '\n')).toBe('$ eslint .\n✓ 24 files, no problem');
});

for (const scheme of ['light', 'dark'] as const) {
    test(`reads at any width, and by everybody (${scheme})`, async ({ page }) => {
        await page.emulateMedia({ colorScheme: scheme });
        const chat = new ChatPage(page);
        await page.goto('/?scenario&terminal');
        await chat.send(PROMPT);
        await expect(chat.lastReply).toContainText(ANSWER);
        await expect.poll(() => listed(page)).toHaveLength(3);
        const wide = await gatedViolations(page);
        expect(wide, JSON.stringify(wide, null, 2)).toEqual([]);

        await page.setViewportSize({ width: 375, height: 740 });
        for (const box of [pane(page), row(chat, 'pnpm test').locator('.aparte-terminal-output')]) {
            await expect(box).toBeVisible();
            expect(await box.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
        }
        expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
    });
}
