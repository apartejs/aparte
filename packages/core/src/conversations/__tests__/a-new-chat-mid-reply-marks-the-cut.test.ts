// @vitest-environment jsdom
/**
 * « New chat » in the middle of a reply cuts it, and the saved reply says so.
 *
 * It was saved twice on the way out: once as cut (`interrupted: 'page'`), once more without the mark,
 * so a reload showed a shortened answer as a finished one, and offered no Continue.
 */
import { afterEach, expect, it, vi } from 'vitest';
import { Disk, asked, conversation, openPage } from './pages-on-one-disk.js';

afterEach(() => { document.body.innerHTML = ''; vi.restoreAllMocks(); });

it.each([['a new chat', null], ['another conversation', 'Y']])('leaving for %s saves the reply as cut by the page', async (_label, to) => {
    const disk = new Disk(conversation('X', asked('q0')), conversation('Y', asked('y0')));
    const page = await openPage(disk);
    await page.chat.open('X');
    page.chat.type('a story');
    await vi.waitFor(() => expect(page.chat.replies).toHaveLength(1));
    page.chat.replies[0]!.say('Once upon a');
    await vi.waitFor(() => expect(page.chat.shown().at(-1)).toBe('Once upon a'));
    await page.chat.open(to);
    await vi.waitFor(() => expect(disk.kept('X')).toEqual(['q0', 'a story', 'Once upon a']));
    await new Promise((r) => setTimeout(r, 20));
    expect(disk.read('X').messages.at(-1)!.interrupted).toBe('page');
    page.close();
});
