/**
 * What the reader opened stays as they left it while the reply goes on around it: the same
 * element, open, scrolled where it was. On every example, because a wrapper's message is drawn
 * from the framework's own list and saved from it.
 *
 * Two ways it was taken from them. A framework chat is saved every five seconds of a reply and
 * as its turn ends, and each save drew the message's rows again (apartejs/aparte#313). And the
 * reply closed it itself: the answer's first words folded the reasoning, and a turn's fold shut
 * over it once a text followed (#314).
 *
 * The unit tests hold the rule, row by row. What they cannot show is the chain: a real press on a
 * real disclosure, the page's own timer, and the framework's render in between.
 */
import { test, expect, type ElementHandle } from '@playwright/test';
import { installLlmMock, MOCK_REPLY_MARK } from '../helpers/mock-llm.js';
import { collectPageErrors } from '../helpers/actions.js';
import { ChatPage } from '../helpers/chat.js';

const CONTENT = '.aparte-thinking-content';

/** The very element that was opened, as it stands now. */
const asItStands = (block: ElementHandle<HTMLElement>) => block.evaluate((el, content) => ({
    onThePage: el.isConnected,
    open: (el as HTMLDetailsElement).open,
    scrolled: Math.round(el.querySelector(content)!.scrollTop),
}), CONTENT);

test('reasoning opened while it is written stays open through a save, the answer, and the end of the turn', async ({ page }) => {
    const errors = collectPageErrors(page);
    const mock = await installLlmMock(page, { scenario: 'long-thinking', pace: 5 });
    // The page's clock, so the save that comes every five seconds is not waited for.
    await page.clock.install();
    const chat = new ChatPage(page);
    await page.goto('/');
    await chat.waitUngated();

    // Held in the middle of the reasoning, with more of it than the block shows at once.
    await mock.hold();
    await chat.send('think it over');
    await mock.release(25);
    const reasoning = chat.lastReply.locator('.aparte-segment-thinking');
    await expect(reasoning.locator(CONTENT)).toContainText('reasoning step 20');
    await reasoning.locator('summary').click();
    await expect(reasoning.locator(CONTENT)).toBeVisible();
    await reasoning.locator(CONTENT).evaluate((el) => { el.scrollTop = 40; });
    const block = (await reasoning.elementHandle()) as ElementHandle<HTMLElement>;
    const left = { onThePage: true, open: true, scrolled: 40 };
    expect(await asItStands(block)).toEqual(left);

    await page.clock.fastForward(6_000);
    await mock.release(1);
    await expect(reasoning.locator(CONTENT)).toContainText('reasoning step 25');
    expect(await asItStands(block), 'after the save').toEqual(left);

    await mock.resume();
    await expect(chat.lastReply).toContainText(MOCK_REPLY_MARK);
    await expect(chat.streaming()).toHaveCount(0);
    // The save of the finished reply comes right behind it.
    await page.clock.fastForward(1_000);
    expect(await asItStands(block), 'after the turn').toEqual(left);
    expect(errors).toEqual([]);
});

for (const { turns, name, keyboard } of [
    { turns: 'folded', name: 'closed by default', keyboard: false },
    { turns: 'open', name: 'kept open while it works', keyboard: true },
]) {
    test(`a turn's fold, ${name}, does not shut over reasoning the reader opened`, async ({ page }) => {
        const errors = collectPageErrors(page);
        const chat = new ChatPage(page);
        await page.goto(`/?scenario&turns=${turns}`);
        await chat.waitUngated();
        // Large print in a small window: one line of reasoning is enough to scroll through.
        await page.addStyleTag({ content: `${CONTENT} { max-height: 60px; font-size: 90px; line-height: 2; }` });
        await chat.send('Reason, then search.');
        const reasoning = chat.lastReply.locator('.aparte-segment-thinking');
        const summary = reasoning.locator('summary');
        if (keyboard) await summary.press('Enter');
        else await summary.click();
        await reasoning.locator(CONTENT).evaluate((el) => { el.scrollTop = 40; });
        const block = (await reasoning.elementHandle()) as ElementHandle<HTMLElement>;
        await expect(chat.lastReply.locator('.aparte-turn'), 'read before the search joins it').toHaveCount(0);

        await expect(chat.lastReply).toContainText('the release notes are missing', { timeout: 20_000 });
        await expect(chat.streaming()).toHaveCount(0);

        const fold = chat.lastReply.locator('.aparte-turn');
        await expect(fold.locator('.aparte-turn__label'), 'the search joined it, and both are done').toHaveText(/1 tool/);
        await expect(fold).toHaveAttribute('open', '');
        await expect(reasoning.locator(CONTENT)).toBeVisible();
        expect(await asItStands(block)).toEqual({ onThePage: true, open: true, scrolled: 40 });
        if (keyboard) await expect(summary, 'the keyboard is where it was').toBeFocused();
        expect(errors).toEqual([]);
    });
}
