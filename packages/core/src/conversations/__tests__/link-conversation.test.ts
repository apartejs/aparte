/**
 * A session and the conversation it is kept in, with no page: opened, created, saved, shared with
 * another session and another tab, deleted under it.
 *
 * @vitest-environment node
 */
import { describe, expect, it, vi } from 'vitest';
import { Disk, open, openPage, saved, says, settle, words } from './saved-pages.js';

describe('a session kept in a conversation', () => {
    it('the first message creates it, and it opens again as it was', async () => {
        const disk = new Disk();
        const created = vi.fn();
        const one = await openPage(disk, [[says('hello')]], { link: { onCreated: created } });
        expect(one.session.getSnapshot().conversationId).toBeNull();
        await one.session.send('hi');
        await one.link.save();
        const id = one.session.getSnapshot().conversationId!;
        expect(created.mock.calls).toEqual([[id]]);
        expect(disk.said(id)).toEqual(['hi', 'hello']);
        expect(disk.read(id).title).toBe('hi');
        one.close();

        const two = await openPage(disk, [[says('again')]], { link: { id } });
        expect(await two.link.ready).toBe(true);
        expect(two.session.getMessages().map((m) => (m.role === 'user' ? m.content : words(m)))).toEqual(['hi', 'hello']);
        await two.session.send('more');
        await two.link.save();
        expect(disk.said(id)).toEqual(['hi', 'hello', 'more', 'again']);
    });

    it('every version is kept, and the one on screen', async () => {
        const disk = new Disk();
        const { session, link } = await openPage(disk, [[says('A')], [says('B')]]);
        await session.send('q');
        await session.retry(session.getMessages()[1]!.id);
        session.switchVersion(session.getMessages()[1]!.id, 'prev');
        await link.save();
        const id = session.getSnapshot().conversationId!;
        expect(disk.said(id)).toEqual(['q', 'A', 'B']);
        const again = await openPage(disk, [], { link: { id } });
        await again.link.ready;
        expect(words(again.session.getMessages()[1])).toBe('A');
        expect(again.session.can(again.session.getMessages()[1]!.id).versions).toEqual({ index: 0, count: 2 });
    });

    it('a message sent while the conversation opens comes after what it held, on screen and on the disk', async () => {
        const disk = new Disk();
        disk.rows.set('X', saved('X', 'before'));
        disk.slow = 10;
        const { session, link } = await openPage(disk, [[says('yes')]], { link: { id: 'X' } });
        await session.send('after');
        expect(session.getMessages().map((m) => (m.role === 'user' ? m.content : words(m)))).toEqual(['before', 'after', 'yes']);
        await link.save();
        expect(disk.said('X')).toEqual(['before', 'after', 'yes']);
    });

    it('two messages sent while it opens leave one after the other', async () => {
        const disk = new Disk();
        disk.rows.set('X', saved('X', 'before'));
        disk.slow = 10;
        const { session } = await openPage(disk, [[says('1')], [says('2')]], { link: { id: 'X' } });
        void session.send('one');
        await session.send('two');
        await vi.waitFor(() => expect(session.getMessages().map((m) => (m.role === 'user' ? m.content : words(m)))).toEqual(['before', 'one', '1', 'two', '2']));
    });

    it('a conversation nobody has: said, and the first message creates one', async () => {
        const disk = new Disk();
        const { session, link } = await openPage(disk, [[says('hello')]], { link: { id: 'gone' } });
        expect(await link.ready).toBe(false);
        await session.send('hi');
        await link.save();
        expect([...disk.rows.keys()]).toEqual([session.getSnapshot().conversationId]);
    });

    it('a store that refuses is said, and the next save carries what it held', async () => {
        const disk = new Disk();
        const refused = vi.fn();
        const { session, link } = await openPage(disk, [[says('one')], [says('two')]], { link: { onSaveError: refused } });
        await session.send('a');
        await link.save();
        disk.broken = true;
        await session.send('b');
        await link.save();
        expect(refused).toHaveBeenCalled();
        disk.broken = false;
        session.append({ id: 'n', role: 'user', content: 'note', timestamp: 9 });
        await link.save();
        expect(disk.said(session.getSnapshot().conversationId!)).toEqual(['a', 'one', 'b', 'two', 'note']);
    });

    it('a reply being written is saved as it goes, cut by the page if it closes there', async () => {
        const disk = new Disk();
        const one = open();
        const page = await openPage(disk, [one.turn], { link: { saveWhileStreaming: 5 } });
        void page.session.send('q');
        await settle();
        one.say('half');
        await settle(30);
        page.close();
        const id = page.session.getSnapshot().conversationId!;
        expect(disk.messages(id)[1]).toMatchObject({ interrupted: 'page', status: 'completed' });
        expect(disk.said(id)).toEqual(['q', 'half']);
        page.session.dispose();
    });

    it('whoever makes the session closes it: the request is cut, the text it had is on the disk', async () => {
        const disk = new Disk();
        const one = open();
        const { session, link, manager } = await openPage(disk, [one.turn], { link: { saveWhileStreaming: false } });
        const turn = session.send('q');
        await settle();
        one.say('half');
        await settle();
        const id = session.getSnapshot().conversationId!;
        session.dispose();
        await turn;
        await manager.written(id);
        expect(one.cut).toBe(true);
        expect(disk.said(id)).toEqual(['q', 'half']);
        expect(disk.messages(id)[1]).toMatchObject({ status: 'completed', interrupted: 'page' });
        void link;
    });

    it('closed while its first message creates it: the question is on the disk all the same', async () => {
        const disk = new Disk();
        disk.slow = 10;
        const one = open();
        const { session } = await openPage(disk, [one.turn]);
        const turn = session.send('q');
        await settle(1);
        session.dispose();
        await turn;
        await settle(80);
        expect([...disk.rows.values()].map((row) => (JSON.parse(row) as { messages: { content: string }[] }).messages[0]!.content)).toEqual(['q']);
    });

    it('a message the app writes itself between two replies is saved', async () => {
        const disk = new Disk();
        const { session, link } = await openPage(disk, [[says('hello')]]);
        await session.send('hi');
        session.append({ id: 'marie', role: 'assistant', content: 'I take over.', timestamp: 3, author: { name: 'Marie' } } as never);
        await settle();
        await link.save();
        expect(disk.messages(session.getSnapshot().conversationId!).map((m) => m.id)).toContain('marie');
    });

    it.each(['here', 'elsewhere'])('deleted %s while it is open: it empties, writes nothing, and the next message starts another', async (where) => {
        const disk = new Disk();
        disk.rows.set('X', saved('X', 'before'));
        const one = open();
        const page = await openPage(disk, [one.turn, [says('new')]], { link: { id: 'X', saveWhileStreaming: 5 } });
        await page.link.ready;
        const turn = page.session.send('q');
        await settle();
        one.say('half');
        await settle();
        if (where === 'here') await page.manager.delete('X');
        else {
            disk.rows.delete('X');
            // Heard of at the next save that has something to write.
            one.say(' more');
        }
        await vi.waitFor(() => expect(page.session.getSnapshot().conversationId).toBeNull());
        await turn;
        expect(one.cut).toBe(true);
        expect(page.session.getMessages()).toEqual([]);
        await settle(20);
        expect(disk.rows.size).toBe(0);
        await page.session.send('again');
        await page.link.save();
        const id = page.session.getSnapshot().conversationId!;
        expect(id).not.toBe('X');
        expect(disk.said(id)).toEqual(['again', 'new']);
    });

    it('a list still being read is no deletion', async () => {
        const disk = new Disk();
        disk.rows.set('X', saved('X', 'before'));
        const { session, link, manager } = await openPage(disk, [], { link: { id: 'X' } });
        await link.ready;
        manager.clearActive();
        expect(session.getSnapshot().conversationId).toBe('X');
        expect(session.getMessages()).toHaveLength(1);
    });
});

describe('two sessions in one conversation', () => {
    const both = async (first: Parameters<typeof openPage>[1], second: Parameters<typeof openPage>[1]) => {
        const disk = new Disk();
        disk.rows.set('X', saved('X', 'start'));
        const a = await openPage(disk, first, { link: { id: 'X', saveWhileStreaming: 5 } });
        await a.link.ready;
        return { disk, a, b: async () => { const b = await openPage(disk, second, { manager: a.manager, link: { id: 'X', saveWhileStreaming: 5 } }); await b.link.ready; return b; } };
    };

    it.each(['the first ends last', 'the first ends first'])('both write at the same time, %s: nothing is lost, and each ends up showing all', async (order) => {
        const [one, two] = [open(), open()];
        const { disk, a, b: openB } = await both([one.turn], [two.turn]);
        const turnA = a.session.send('question A');
        await settle();
        one.say('answer ');
        await settle(30);
        const b = await openB();
        const turnB = b.session.send('question B');
        await settle();
        two.say('answer B');
        await settle();
        const endA = async (): Promise<void> => { one.say('A'); one.end(); await turnA; };
        const endB = async (): Promise<void> => { two.end(); await turnB; };
        for (const end of order === 'the first ends last' ? [endB, endA] : [endA, endB]) await end();
        await a.link.save();
        await b.link.save();
        await settle(20);
        const all = ['answer A', 'answer B', 'question A', 'question B', 'start'];
        expect(disk.said('X').sort()).toEqual(all);
        for (const { session } of [a, b]) {
            expect(session.exportTree().messages.map(({ message }) => (message.role === 'user' ? message.content : words(message))).sort()).toEqual(all);
        }
    });

    it('a note put by one on the reply the other writes: both stay', async () => {
        const one = open();
        const { disk, a, b: openB } = await both([one.turn], []);
        const turn = a.session.send('q');
        await settle();
        one.say('one ');
        await settle(30);
        const b = await openB();
        const reply = b.session.getMessages().at(-1)!.id;
        b.session.update(reply, { metadata: { note: 5 } });
        await settle(20);
        one.say('two');
        one.end();
        await turn;
        await a.link.save();
        const kept = disk.messages('X').find((m) => m.id === reply)!;
        expect(words(kept)).toBe('one two');
        expect(kept.metadata).toEqual({ note: 5 });
        expect(kept.interrupted).toBeUndefined();
        await settle();
        expect(words(b.session.getMessage(reply))).toBe('one two');
    });
});

describe('two tabs on one conversation', () => {
    it('both write at the same time, twenty times: everything is there', async () => {
        for (let i = 0; i < 20; i++) {
            const disk = new Disk();
            disk.slow = i % 3;
            disk.rows.set('X', saved('X', 'start'));
            const [a, b] = await Promise.all([openPage(disk, [[says('A')]], { link: { id: 'X' } }), openPage(disk, [[says('B')]], { link: { id: 'X' } })]);
            await Promise.all([a.session.send('question A'), b.session.send('question B')]);
            await Promise.all([a.link.save(), b.link.save()]);
            expect(disk.said('X').sort()).toEqual(['A', 'B', 'question A', 'question B', 'start']);
        }
    });

    it('renamed in one while the other writes: the name stays', async () => {
        const disk = new Disk();
        disk.rows.set('X', saved('X', 'start'));
        const a = await openPage(disk, [[says('A')]], { link: { id: 'X' } });
        const b = await openPage(disk, [], { link: { id: 'X' } });
        await b.manager.updateTitle('X', 'My name');
        await a.session.send('question A');
        await a.link.save();
        expect(disk.read('X').title).toBe('My name');
        expect(disk.said('X')).toContain('question A');
    });
});
