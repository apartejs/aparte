/**
 * One Markdown engine for the whole reply: the last chunk already looks as the finished reply.
 *
 * With a second engine for the finished reply, whatever the two read differently moved when the
 * reply ended: brackets came back, a paragraph left its list, a column moved. The unit suite holds
 * each construct to what marked draws; what only a browser can say is that nothing moves on screen.
 */

import { test, expect } from '@playwright/test';
import { installLlmMock } from '../helpers/mock-llm.js';
import { collectPageErrors } from '../helpers/actions.js';
import { ChatPage } from '../helpers/chat.js';

interface Look { text: string; heights: number[] }

test('a finished reply looks as it did at its last chunk', async ({ page }) => {
    const errors = collectPageErrors(page);
    await installLlmMock(page, { scenario: 'markdown-mix', pace: 15 });
    const chat = new ChatPage(page);
    await page.goto('/');

    // The reply as it was after the last thing written while it streamed.
    await page.evaluate(() => {
        const w = window as unknown as { __look: (el: Element) => unknown; __last: unknown };
        w.__look = (message) => {
            const parts = [...message.querySelectorAll<HTMLElement>('.aparte-segment-content')];
            return { text: parts.map((p) => p.innerText).join('\n'), heights: parts.map((p) => Math.round(p.getBoundingClientRect().height)) };
        };
        new MutationObserver(() => {
            const message = document.querySelector('.aparte-message[data-streaming="true"]');
            if (message) w.__last = w.__look(message);
        }).observe(document.body, { subtree: true, childList: true, characterData: true });
    });

    await chat.sendAndSettle('how do I change it?', { expect: 'A paragraph after the list.' });
    const reply = chat.lastReply;
    const last = await page.evaluate(() => (window as unknown as { __last: unknown }).__last) as Look;
    const finished = await reply.evaluate((el) => (window as unknown as { __look: (el: Element) => unknown }).__look(el)) as Look;

    expect(last.text).toContain('A paragraph after the list.');
    expect(finished).toEqual(last);

    // And it is the right reading, not twice the same wrong one.
    await expect(reply.locator('p').first()).toHaveText('The first cell is arr[0], so arr[0] holds 2**31 and *.ts stays as typed.');
    await expect(reply.locator('ol > li')).toHaveCount(2);
    await expect(reply.locator('ol > li').first()).toContainText('It is in https://example.com/docs.');
    await expect(reply.locator('a')).toHaveAttribute('href', 'https://example.com/docs');
    await expect(reply.locator('ol > li').last().locator('ul > li')).toHaveCount(2);
    for (const cell of await reply.locator('tr > :last-child').all()) await expect(cell).toHaveCSS('text-align', /right|end/);
    await expect(reply.locator('li').filter({ hasText: 'A paragraph after the list.' })).toHaveCount(0);
    expect(errors, `uncaught page errors:\n${errors.join('\n')}`).toEqual([]);
});
