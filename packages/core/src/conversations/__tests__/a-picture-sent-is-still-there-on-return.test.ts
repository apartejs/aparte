// @vitest-environment jsdom
/**
 * A picture sent is still there when its conversation is opened again.
 *
 * A new chat, or another conversation still to be fetched, emptied the transcript the way a reset
 * does, and gave back the pictures' URLs. The manager keeps the conversation in memory: opened again
 * without a reload, it drew a broken image.
 */
import { afterEach, expect, it, vi } from 'vitest';
import { Disk, asked, conversation, exchange, openPage } from './pages-on-one-disk.js';

afterEach(() => { document.body.innerHTML = ''; vi.restoreAllMocks(); });

it.each([['a new chat', null], ['a conversation still to be fetched', 'Y']])('after %s', async (_label, to) => {
    let urls = 0;
    const gone = new Set<string>();
    // jsdom has no object URLs.
    Object.assign(URL, { createObjectURL: () => `blob:${++urls}`, revokeObjectURL: (url: string) => { gone.add(url); } });
    const page = await openPage(new Disk(conversation('X'), conversation('Y', asked('y0'))));
    await page.chat.open('X');
    page.chat.composer.addAttachments([new File(['png'], 'cat.png', { type: 'image/png' })]);
    await exchange(page.chat, 'look', 'a cat', (test) => vi.waitFor(test));
    await vi.waitFor(() => expect(page.chat.shown()).toEqual(['look', 'a cat']));
    await page.chat.open(to);
    await page.chat.open('X');
    const { url } = page.chat.viewport.getMessages()[0]!.attachments![0]!;
    expect(url).toMatch(/^blob:/);
    expect(gone.has(url!)).toBe(false);
    page.close();
});
