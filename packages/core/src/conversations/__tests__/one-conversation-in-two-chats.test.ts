// @vitest-environment jsdom
/**
 * Two chats of a page show the same conversation, and neither writes over the other.
 *
 * Each chat saves the transcript it holds, and the last one to save was the whole record: what the
 * other had asked, and the reply it got, was gone from the store at the next reload. A save now
 * writes what ITS chat changed, on the record as it stands.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Disk, answered, asked, conversation, exchange, openPage, reopened, settle } from './pages-on-one-disk.js';

afterEach(() => { document.body.innerHTML = ''; vi.restoreAllMocks(); });
const until = (test: () => void) => vi.waitFor(test);
const start = () => new Disk(conversation('X', asked('q0'), answered('r0')), conversation('Y', asked('y0')));

describe('one conversation in two chats', () => {
    it('A leaves it during its reply, which is cut, B opens it and writes in it: the four messages are kept', async () => {
        const disk = start();
        const page = await openPage(disk, { chats: ['a', 'b'], manager: { backgroundReplies: false } });
        const { a, b } = page.chats as never as Record<'a' | 'b', typeof page.chat>;
        await a.open('X');
        a.type('question A');
        await until(() => expect(a.replies).toHaveLength(1));
        a.replies[0]!.say('half');
        await until(() => expect(a.shown().at(-1)).toBe('half'));
        await a.open('Y');
        await b.open('X');
        await exchange(b, 'question B', 'reply B', until);
        await until(() => expect(disk.kept('X')).toContain('reply B'));
        a.replies[0]!.end();
        await settle(20);
        page.close();
        expect(await reopened(disk, 'X')).toEqual(['q0', 'r0', 'question A', 'half', 'question B', 'reply B']);
    });

    it('both have it open and both ask: a reload shows the two questions and the two replies', async () => {
        const disk = start();
        const page = await openPage(disk, { chats: ['a', 'b'] });
        const { a, b } = page.chats as never as Record<'a' | 'b', typeof page.chat>;
        await a.open('X');
        await b.open('X');
        a.type('question A');
        await until(() => expect(a.replies).toHaveLength(1));
        a.replies[0]!.say('reply');
        await until(() => expect(a.shown().at(-1)).toBe('reply'));
        await exchange(b, 'question B', 'reply B', until);
        await until(() => expect(b.shown().at(-1)).toBe('reply B'));
        a.replies[0]!.say(' A');
        a.replies[0]!.end();
        await settle(30);
        page.close();
        expect(await reopened(disk, 'X')).toEqual(['q0', 'r0', 'question A', 'reply A', 'question B', 'reply B']);
    });
});
