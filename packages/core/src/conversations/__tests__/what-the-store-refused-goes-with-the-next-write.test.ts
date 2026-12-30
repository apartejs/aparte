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
    const disk = new Disk(), refused = new Set<string>(), tried: string[] = [];
    const adapter = disk.adapter({ update });
    const gate = (c: AparteConversation): void => { tried.push(c.title); if (refused.has(c.title)) throw new Error('out of reach'); };
    const { save, update: change } = adapter;
    adapter.save = async (c) => { gate(c); await save.call(adapter, c); };
    if (change) adapter.update = (id, fn) => change.call(adapter, id, (stored) => { const next = fn(stored); if (next) gate(next); return next; });
    const manager = new AparteConversationManager(adapter);
    await manager.init();
    return { disk, manager, refused, tried };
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
