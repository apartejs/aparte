// @vitest-environment jsdom
/**
 * The store refuses for a moment (a server out of reach) while a reply ends, and the person is in another
 * conversation when it answers again. What it refused goes with the first write that lands, whichever
 * conversation that one is of: nobody comes back to the first one, and a closed page would take the reply with it.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AparteConversationManager } from '../conversation-manager.js';
import { Disk, asked, conversation, exchange, openPage, settle } from './pages-on-one-disk.js';
import type { AparteConversation } from '../types.js';

/** A save of the chat's own that the store refuses is said by an unhandled rejection, as it always was. */
const refusal = (): void => {};
beforeEach(() => { vi.spyOn(console, 'warn').mockImplementation(() => {}); process.on('unhandledRejection', refusal); });
afterEach(async () => { await settle(5); process.off('unhandledRejection', refusal); document.body.innerHTML = ''; vi.restoreAllMocks(); });

/** A store that refuses the conversations named, and says what it was asked to keep. */
async function managed(update: boolean) {
    const disk = new Disk(), refused = new Set<string>(), answerLost = new Set<string>(), tried: string[] = [];
    const adapter = disk.adapter({ update });
    const gate = (c: AparteConversation): void => { tried.push(c.title); if (refused.has(c.title)) throw new Error('out of reach'); };
    const { save, update: change } = adapter;
    adapter.save = async (c) => { gate(c); await save.call(adapter, c); if (answerLost.has(c.title)) throw new Error('no answer'); };
    if (change) adapter.update = (id, fn) => change.call(adapter, id, (stored) => { const next = fn(stored); if (next) gate(next); return next; });
    const manager = new AparteConversationManager(adapter);
    await manager.init();
    return { disk, manager, refused, answerLost, tried };
}

describe.each([['a store with update', true], ['a store without', false]])('%s', (_label, update) => {
    it('the next write that lands takes the others along', async () => {
        const { disk, manager, refused } = await managed(update);
        const [a, b, c] = [await manager.createNew('a'), await manager.createNew('b'), await manager.createNew('c')];
        refused.add('a').add('b');
        await expect(manager.updateMessages(a.id, [asked('a1')])).rejects.toThrow('out of reach');
        await expect(manager.updateMessages(b.id, [asked('b1')])).rejects.toThrow('out of reach');
        refused.clear();
        await manager.updateMessages(c.id, [asked('c1')]);
        await settle(5);
        expect([a, b, c].map(({ id }) => disk.kept(id))).toEqual([['a1'], ['b1'], ['c1']]);
    });

    it('one the store always refuses is tried once for each write that lands, and never by itself', async () => {
        const { manager, refused, tried } = await managed(update);
        const [a, b] = [await manager.createNew('a'), await manager.createNew('b')];
        refused.add('a');
        await expect(manager.updateMessages(a.id, [asked('a1')])).rejects.toThrow('out of reach');
        tried.length = 0;
        await manager.updateMessages(b.id, [asked('b1')]);
        await settle(20);
        expect(tried).toEqual(['b', 'a']);
    });

    it('one deleted meanwhile does not come back', async () => {
        const { disk, manager, refused } = await managed(update);
        const [a, b] = [await manager.createNew('a'), await manager.createNew('b')];
        refused.add('a');
        await expect(manager.updateMessages(a.id, [asked('a1')])).rejects.toThrow('out of reach');
        refused.clear();
        await manager.delete(a.id);
        await manager.updateMessages(b.id, [asked('b1')]);
        await settle(5);
        expect([...disk.rows.keys()]).toEqual([b.id]);
    });

    /** Another device writes in `id`, or renames it, straight in the store. */
    const elsewhere = (disk: Disk, id: string, change: (c: AparteConversation) => void): void => {
        const row = disk.read(id);
        change(row);
        disk.rows.set(id, JSON.stringify(row));
    };

    it('what another device wrote meanwhile stays, beside what was refused here', async () => {
        const { disk, manager, refused } = await managed(update);
        const [a, b] = [await manager.createNew('a'), await manager.createNew('b')];
        await manager.updateMessages(a.id, [asked('q0')]);
        refused.add('a');
        await expect(manager.updateMessages(a.id, [asked('q0'), asked('mine')])).rejects.toThrow('out of reach');
        refused.clear();
        elsewhere(disk, a.id, (c) => { c.title = 'Named there'; c.autoTitle = false; c.messages.push(asked('theirs1'), asked('theirs2')); });
        await manager.updateMessages(b.id, [asked('b1')]);
        await settle(5);
        const here = manager.conversations.find((c) => c.id === a.id)!.messages.map((m) => m.content);
        expect(disk.read(a.id).title).toBe('Named there');
        if (update) {
            expect(disk.kept(a.id)).toEqual(expect.arrayContaining(['q0', 'theirs1', 'theirs2', 'mine']));
            expect(here, 'and the page has what is in the store').toEqual(expect.arrayContaining(['theirs1', 'mine']));
        } else {
            // It cannot put the two together: what is there is left alone, and this page keeps what it holds.
            expect(disk.kept(a.id)).toEqual(['q0', 'theirs1', 'theirs2']);
            expect(here).toEqual(['q0', 'mine']);
        }
    });

    it('one deleted on another device does not come back', async () => {
        const { disk, manager, refused } = await managed(update);
        const [a, b] = [await manager.createNew('a'), await manager.createNew('b')];
        refused.add('a');
        await expect(manager.updateMessages(a.id, [asked('a1')])).rejects.toThrow('out of reach');
        refused.clear();
        disk.rows.delete(a.id);
        await manager.updateMessages(b.id, [asked('b1')]);
        await settle(5);
        expect([...disk.rows.keys()]).toEqual([b.id]);
        // With no `update`, a store that answers nothing may be one that is down: nothing leaves the screen for that.
        expect(manager.conversations.map((c) => c.id)).toEqual(update ? [b.id] : [b.id, a.id]);
    });

    it('one refused as it was made is kept by a store that answers an unknown conversation with an error', async () => {
        const { disk, manager, refused } = await managed(update);
        const { adapter } = manager, { loadFull } = adapter;
        adapter.loadFull = async (id) => { if (!disk.rows.has(id)) throw new Error('404'); return loadFull!.call(adapter, id); };
        refused.add('a');
        const a = await manager.createNew('a');
        refused.clear();
        await manager.updateMessages(a.id, [asked('a1')]);
        expect(disk.kept(a.id)).toEqual(['a1']);
    });

    it('a store that gives messages ids of its own does not get them twice', async () => {
        const { disk, manager, refused } = await managed(update);
        const [a, b] = [await manager.createNew('a'), await manager.createNew('b')];
        await manager.updateMessages(a.id, [asked('q0'), asked('q1')]);
        refused.add('a');
        await expect(manager.updateMessages(a.id, [asked('q0'), asked('q1'), asked('q2')])).rejects.toThrow('out of reach');
        refused.clear();
        if (update) return; // `update` is handed the stored record, whose ids are the contract
        elsewhere(disk, a.id, (c) => { c.messages = c.messages.map((m, i) => ({ ...m, id: `row-${i}` })); });
        await manager.updateMessages(b.id, [asked('b1')]);
        await settle(5);
        expect(disk.kept(a.id)).toEqual(['q0', 'q1']);
        await manager.updateMessages(a.id, [asked('q0'), asked('q1'), asked('q2'), asked('q3')]);
        expect(disk.kept(a.id)).toEqual(['q0', 'q1', 'q2', 'q3']);
    });

    it.skipIf(update)('a store that changes what it is given is not read again at every write', async () => {
        const { disk, manager, refused } = await managed(update);
        const [a, b] = [await manager.createNew('a'), await manager.createNew('b')];
        await manager.updateMessages(a.id, [asked('q0')]);
        refused.add('a');
        await expect(manager.updateMessages(a.id, [asked('q0'), asked('q1')])).rejects.toThrow('out of reach');
        refused.clear();
        elsewhere(disk, a.id, (c) => { c.messages = c.messages.map((m) => ({ ...m, savedAt: 'today' })); });
        disk.reads = 0;
        const said = [];
        for (const word of ['b1', 'b2', 'b3', 'b4']) { said.push(asked(word)); await manager.updateMessages(b.id, [...said]); await settle(3); }
        expect(disk.reads).toBe(1);
        // Its own next save still writes it whole.
        await manager.updateMessages(a.id, [asked('q0'), asked('q1'), asked('q2')]);
        expect(disk.kept(a.id)).toEqual(['q0', 'q1', 'q2']);
    });

    it('one the store took without being able to say so is not written over', async () => {
        const { disk, manager, answerLost } = await managed(update);
        const b = await manager.createNew('b');
        answerLost.add('a');
        const a = await manager.createNew('a');
        answerLost.clear();
        elsewhere(disk, a.id, (c) => { c.messages.push(asked('theirs')); });
        await manager.updateMessages(b.id, [asked('b1')]);
        await settle(5);
        expect(disk.kept(a.id)).toEqual(['theirs']);
    });

    it('each is tried once for a write that lands, however many are owed', async () => {
        const { manager, refused, tried } = await managed(update);
        const rows = [];
        for (const title of ['a', 'b', 'c', 'd', 'e', 'z']) rows.push(await manager.createNew(title));
        for (const c of rows.slice(0, 5)) { refused.add(c.title); await expect(manager.updateMessages(c.id, [asked(`${c.title}1`)])).rejects.toThrow(); }
        refused.delete('a'); refused.delete('b');
        tried.length = 0;
        await manager.updateMessages(rows[5]!.id, [asked('z1')]);
        await settle(20);
        expect([...tried].sort()).toEqual(['a', 'b', 'c', 'd', 'e', 'z']);
    });

    it('the list read again while it lands does not go back to what the store had', async () => {
        const { disk, manager, refused } = await managed(update);
        const [a, b] = [await manager.createNew('a'), await manager.createNew('b')];
        await manager.updateMessages(a.id, [asked('q0')]);
        refused.add('a');
        await expect(manager.updateMessages(a.id, [asked('q0'), asked('the reply')])).rejects.toThrow('out of reach');
        refused.clear();
        // The store answers the list with what it held then, after the owed write has landed.
        const { adapter } = manager, { loadAll } = adapter;
        delete adapter.loadMeta;
        adapter.loadAll = async () => { const rows = await loadAll.call(adapter); await settle(20); return rows; };
        const listed = manager.init();
        await manager.updateMessages(b.id, [asked('b1')]);
        await listed;
        expect(manager.conversations.find((c) => c.id === a.id)!.messages.map((m) => m.content)).toEqual(['q0', 'the reply']);
        await manager.updateMessages(a.id, [asked('q0'), asked('the reply'), asked('next')]);
        expect(disk.kept(a.id)).toEqual(['q0', 'the reply', 'next']);
    });

    it('a reply that ended while the store refused is kept once the person writes elsewhere', async () => {
        const disk = new Disk(conversation('a', asked('q0')), conversation('b', asked('b0')));
        const page = await openPage(disk, { update });
        await page.chat.open('a');
        page.chat.type('q1');
        await vi.waitFor(() => expect(page.chat.replies).toHaveLength(1));
        disk.full = true;
        page.chat.replies[0]!.say('the reply');
        page.chat.replies[0]!.end();
        await settle(20);
        await page.chat.open('b');
        await settle(5);
        expect(disk.kept('a')).not.toContain('the reply');
        disk.full = false;
        await exchange(page.chat, 'b1', 'told', vi.waitFor);
        await vi.waitFor(() => expect(disk.kept('a')).toEqual(['q0', 'q1', 'the reply']));
        page.close();
    });

    it.skipIf(update)('a server that is down and answers nothing takes nothing off the screen', async () => {
        const disk = new Disk(conversation('a', asked('q0')));
        const adapter = disk.adapter({ update: false }), { loadFull, loadAll } = adapter;
        // `r.ok ? r.json() : null`, as most are written: a 503, or a session that has expired.
        adapter.loadFull = async (id) => (disk.full ? null : loadFull!.call(adapter, id));
        adapter.loadAll = async () => (disk.full ? [] : loadAll.call(adapter));
        const page = await openPage(disk, { adapter });
        await page.chat.open('a');
        disk.full = true;
        await exchange(page.chat, 'q1', 'r1', vi.waitFor);
        await settle(20);
        window.dispatchEvent(new Event('pagehide'));
        page.chat.type('q2');
        await vi.waitFor(() => expect(page.chat.replies).toHaveLength(2));
        expect(page.chat.shown().slice(0, 4)).toEqual(['q0', 'q1', 'r1', 'q2']);
        expect(page.manager.conversations.map((c) => c.id)).toEqual(['a']);
        disk.full = false;
        page.chat.replies[1]!.say('r2');
        page.chat.replies[1]!.end();
        await vi.waitFor(() => expect(disk.kept('a')).toEqual(['q0', 'q1', 'r1', 'q2', 'r2']));
        page.close();
    });

    it('nothing more is written before the page closes: it is tried then', async () => {
        const disk = new Disk(conversation('a', asked('q0')));
        const page = await openPage(disk, { update });
        await page.chat.open('a');
        disk.full = true;
        page.chat.viewport.appendMessage(asked('a note'));
        await settle(5);
        await page.chat.open(null);
        await settle(5);
        disk.full = false;
        window.dispatchEvent(new Event('pagehide'));
        await vi.waitFor(() => expect(disk.kept('a')).toEqual(['q0', 'a note']));
        page.close();
    });
});
