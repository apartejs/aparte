// @vitest-environment jsdom
/**
 * The manager's list changes under a chat that goes on: read again from the store (`init()`), or with a deletion
 * the store refused. What the chat writes is saved all the same.
 * R22 and R23 of the review of `next` on 2026-12-24.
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

    it('what the store refused is still there', async () => {
        const p = await page();
        const id = await asked(p, 'zero');
        const { adapter } = p.manager;
        const save = adapter.save.bind(adapter);
        adapter.save = async () => { throw new Error('500'); };
        p.send('one');
        await (await nth(p, 2)).text('refused');
        await p.replies[1]!.end();
        await tick(20);
        adapter.save = save;
        await p.manager.init();
        expect(p.manager.conversations.find((c) => c.id === id)!.messages).toHaveLength(4);
    });

    it('and is written again when the store takes writes again, though nothing changed since', async () => {
        const p = await page();
        const id = await asked(p, 'zero');
        const { adapter } = p.manager;
        const save = adapter.save.bind(adapter);
        adapter.save = async () => { throw new Error('500'); };
        p.send('one');
        await (await nth(p, 2)).text('refused');
        await p.replies[1]!.end();
        await tick(20);
        adapter.save = save;
        await p.open(null);
        await until(() => expect(p.saved(id).at(-1)).toBe('a:refused'));
    });

    it('twice at once: the last list asked for is the one that stands', async () => {
        const p = await page();
        const a = await asked(p, 'a');
        await p.open(null);
        const b = await asked(p, 'b');
        await p.open(null);
        const answer = slowList(p);
        const first = p.manager.init();
        p.disk.delete(b);
        p.disk.set(a, { ...p.disk.get(a), title: 'renamed elsewhere' });
        const second = p.manager.init();
        answer();
        await Promise.all([first, second]);
        expect(p.manager.conversations.map((c) => c.title)).toEqual(['renamed elsewhere']);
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
    it('it never left the list, and what comes next in it is kept', async () => {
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
        expect(heard).toEqual([]);
        expect(p.seen()).toEqual(['u:second', 'a:re second']);
        p.send('more');
        await (await nth(p, 3)).text('kept');
        await p.replies[2]!.end();
        await until(() => expect(p.saved(id)).toEqual(['u:second', 'a:re second', 'u:more', 'a:kept']));
        expect(p.saved(first)).toEqual(['u:first', 'a:re first']);
    });

    it('and then does, asked again meanwhile: it does not come back', async () => {
        const p = await page();
        const id = await asked(p, 'zero');
        const answers: (() => void)[] = [];
        const { adapter } = p.manager;
        const gone = adapter.delete.bind(adapter);
        adapter.delete = (one) => new Promise((done, no) => { answers.push(answers.length === 0 ? () => no(new Error('500')) : () => { void gone(one).then(done); }); });
        const first = p.manager.delete(id).catch(() => 'refused');
        p.send('one');
        await (await nth(p, 2)).text('x');
        await p.replies[1]!.end();
        const second = p.manager.delete(id);
        await until(() => expect(answers).toHaveLength(1));
        answers[0]!();
        expect(await first).toBe('refused');
        await until(() => expect(answers).toHaveLength(2));
        answers[1]!();
        await second;
        await tick(20);
        expect(p.disk.has(id)).toBe(false);
        expect(p.seen()).toEqual([]);
    });

    it('an archive asked meanwhile is not lost', async () => {
        const p = await page();
        const id = await asked(p, 'zero');
        const archived: string[] = [];
        let refuse!: () => void;
        p.manager.adapter.archive = async (one) => { archived.push(one); };
        p.manager.adapter.delete = () => new Promise((_done, no) => { refuse = () => no(new Error('500')); });
        const deleting = p.manager.delete(id).catch(() => 'refused');
        const archiving = p.manager.archive(id);
        await tick(5);
        refuse();
        await Promise.all([deleting, archiving]);
        expect(archived).toEqual([id]);
        expect(p.manager.conversations[0]!.archivedAt).toBeTruthy();
    });

    it('a first message sent meanwhile makes a conversation of its own', async () => {
        const p = await page();
        const { id } = await p.manager.createNew();
        let done!: () => void;
        p.manager.adapter.delete = async (one) => { await new Promise<void>((resolve) => { done = resolve; }); p.disk.delete(one); };
        const deleting = p.manager.delete(id);
        p.send('one');
        const reply = await nth(p, 1);
        done();
        await deleting;
        await reply.text('whole');
        await reply.end();
        await until(() => expect(p.saved(p.controller.activeId!)).toEqual(['u:one', 'a:whole']));
        expect(p.controller.activeId).not.toBe(id);
    });

    it('a reply that ends meanwhile is saved, and a change elsewhere in the list does not empty the chat', async () => {
        const p = await page({ manager: { saveWhileStreaming: false } });
        const other = await asked(p, 'other');
        await p.open(null);
        const id = await asked(p, 'zero');
        p.send('one');
        const reply = await nth(p, 2 + 1);
        await reply.text('begun ');
        let refuse!: () => void;
        p.manager.adapter.delete = () => new Promise((_done, no) => { refuse = () => no(new Error('500')); });
        const deleting = p.manager.delete(id);
        await p.manager.pin(other);
        await reply.text('and ended');
        await reply.end();
        await tick(20);
        // Not written over the deletion under way.
        expect(p.saved(id).join()).not.toContain('ended');
        refuse();
        await expect(deleting).rejects.toThrow('500');
        await until(() => expect(p.saved(id).at(-1)).toBe('a:begun and ended'));
        expect(p.seen().at(-1)).toBe('a:begun and ended');
    });
});
