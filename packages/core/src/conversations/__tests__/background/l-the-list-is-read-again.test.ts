// @vitest-environment jsdom
/**
 * The manager's list changes under a chat that goes on: read again from the store (`init()`), or with a deletion
 * the store refused. What the chat writes is saved all the same.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { asked, closePages, holdWrites, nth, page, tick, until, type Page } from './bench.js';

afterEach(() => { closePages(); vi.restoreAllMocks(); });

describe('the list is read again (`init()`) during a reply', () => {
    /** The store answers its list later, and with what it held when it was asked. */
    const slowList = (p: Page): (() => void) => {
        const { adapter } = p.manager;
        const loadAll = adapter.loadAll.bind(adapter);
        let answer!: () => void;
        const wait = new Promise<void>((resolve) => { answer = resolve; });
        adapter.loadAll = async () => { const rows = await loadAll(); await wait; return rows; };
        return answer;
    };

    it('a reply that ends meanwhile is on the disk', async () => {
        const p = await page();
        const id = await asked(p, 'zero');
        p.send('one');
        const reply = await nth(p, 2);
        await reply.text('begin ');
        const answer = slowList(p);
        const read = p.manager.init();
        await reply.text('and end');
        await reply.end();
        await tick(20);
        answer();
        await read;
        await until(() => expect(p.saved(id).at(-1)).toBe('a:begin and end'));
        expect(p.manager.conversations.find((c) => c.id === id)!.messages.at(-1)!.segments).toMatchObject([{ content: 'begin and end' }]);
    });

    it('a conversation its first question is creating stays in the list, and is kept', async () => {
        const p = await page();
        const landed = holdWrites(p);
        p.send('one');
        const reply = await nth(p, 1);
        await reply.text('whole');
        const id = p.controller.pendingId!;
        await p.manager.init();
        landed();
        await reply.end();
        await until(() => expect(p.saved(id)).toEqual(['u:one', 'a:whole']));
        expect(p.manager.conversations.map((c) => c.id)).toEqual([id]);
        p.send('two');
        await (await nth(p, 2)).text('more');
        await p.replies[1]!.end();
        await until(() => expect(p.saved(id)).toEqual(['u:one', 'a:whole', 'u:two', 'a:more']));
    });

    it('a first question asked meanwhile is kept, with all that follows', async () => {
        const p = await page();
        const answer = slowList(p);
        const read = p.manager.init();
        p.send('one');
        const reply = await nth(p, 1);
        await reply.text('whole');
        const id = p.controller.pendingId!;
        answer();
        await read;
        await reply.end();
        await until(() => expect(p.saved(id)).toEqual(['u:one', 'a:whole']));
        expect(p.manager.conversations.map((c) => c.id)).toEqual([id]);
    });

    it('one deleted meanwhile does not come back, and one deleted elsewhere goes', async () => {
        const p = await page();
        const here = await asked(p, 'here');
        await p.open(null);
        const elsewhere = await asked(p, 'elsewhere');
        await p.open(null);
        const answer = slowList(p);
        const read = p.manager.init();
        await p.manager.delete(here);
        answer();
        await read;
        expect(p.manager.conversations.map((c) => c.id)).toEqual([elsewhere]);
        p.disk.delete(elsewhere);
        await p.manager.init();
        expect(p.manager.conversations).toEqual([]);
    });
});

describe('the store refuses to delete the open conversation', () => {
    it('it is in the list again, where it was, and what comes next in it is kept', async () => {
        const p = await page();
        const first = await asked(p, 'first');
        await p.open(null);
        const id = await asked(p, 'second');
        const before = p.manager.conversations.map((c) => c.id);
        const heard: number[] = [];
        p.manager.subscribe((all) => heard.push(all.length));
        p.manager.adapter.delete = async () => { throw new Error('500'); };
        await expect(p.manager.delete(id)).rejects.toThrow('500');
        expect(p.manager.conversations.map((c) => c.id)).toEqual(before);
        expect(heard).toEqual([2]);
        expect(p.seen()).toEqual(['u:second', 'a:re second']);
        p.send('more');
        await (await nth(p, 3)).text('kept');
        await p.replies[2]!.end();
        await until(() => expect(p.saved(id)).toEqual(['u:second', 'a:re second', 'u:more', 'a:kept']));
        expect(p.saved(first)).toEqual(['u:first', 'a:re first']);
    });
});
