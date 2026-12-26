// @vitest-environment jsdom
/**
 * The store refuses for a moment (a server out of reach) while a reply ends, and the person is in another
 * conversation when it answers again. What it refused goes with the first write that lands, whichever
 * conversation that one is of: nobody comes back to the first one, and a closed page would take the reply with it.
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { AparteConversationManager } from '../conversation-manager.js';
import type { AparteConversation, AparteStorageAdapter } from '../types.js';
import type { AparteMessage } from '../../types/models.js';
import { asked, closePages, nth, page, tick, until } from './background/bench.js';

beforeEach(() => { vi.spyOn(console, 'warn').mockImplementation(() => {}); });
afterEach(() => { closePages(); vi.restoreAllMocks(); });

const said = (id: string): AparteMessage => ({ id, role: 'user', content: id, timestamp: 1 });
/** A store that refuses the conversations named. */
function store(update: boolean) {
    const rows = new Map<string, string>(), refused = new Set<string>(), tried: string[] = [];
    const put = (c: AparteConversation): void => {
        tried.push(c.title);
        if (refused.has(c.title)) throw new Error('out of reach');
        rows.set(c.id, JSON.stringify(c));
    };
    const adapter: AparteStorageAdapter = {
        loadAll: async () => [...rows.values()].map((row) => JSON.parse(row) as AparteConversation),
        save: async (c) => put(c),
        delete: async (id) => { rows.delete(id); },
        ...(update ? { update: async (id, change) => { const row = rows.get(id), next = change(row ? JSON.parse(row) as AparteConversation : null); if (next) put(next); } } : {}),
    };
    return { adapter, refused, tried, words: (id: string) => (JSON.parse(rows.get(id)!) as AparteConversation).messages.map((m) => m.content) };
}

it.each([['with update', true], ['without update', false]])('%s: the next write that lands takes the others along', async (_name, update) => {
    const { adapter, refused, words } = store(update);
    const manager = new AparteConversationManager(adapter);
    await manager.init();
    const [a, b, c] = [await manager.createNew('a'), await manager.createNew('b'), await manager.createNew('c')];
    refused.add('a').add('b');
    await expect(manager.updateMessages(a.id, [said('a1')])).rejects.toThrow('out of reach');
    await expect(manager.updateMessages(b.id, [said('b1')])).rejects.toThrow('out of reach');
    refused.clear();
    await manager.updateMessages(c.id, [said('c1')]);
    await tick();
    expect([words(a.id), words(b.id), words(c.id)]).toEqual([['a1'], ['b1'], ['c1']]);
    expect([a, b, c].map(({ id }) => manager.owes(id))).toEqual([false, false, false]);
});

it('one the store always refuses is tried once for each write that lands, and never by itself', async () => {
    const { adapter, refused, tried } = store(true);
    const manager = new AparteConversationManager(adapter);
    await manager.init();
    const [a, b] = [await manager.createNew('a'), await manager.createNew('b')];
    refused.add('a');
    await expect(manager.updateMessages(a.id, [said('a1')])).rejects.toThrow('out of reach');
    tried.length = 0;
    await manager.updateMessages(b.id, [said('b1')]);
    await tick(30);
    expect(tried).toEqual(['b', 'a']);
    expect(manager.owes(a.id)).toBe(true);
});

it('a reply that ended out of sight while the store refused is kept by the next conversation’s save', async () => {
    const p = await page();
    const id = await asked(p, 'one');
    p.send('two');
    const reply = await nth(p, 2);
    await reply.text('half ');
    await p.open(null);
    const { adapter } = p.manager, save = adapter.save.bind(adapter);
    adapter.save = async () => { throw new Error('out of reach'); };
    await reply.text('and whole');
    await reply.end();
    await tick(20);
    adapter.save = save;
    await asked(p, 'elsewhere');
    await until(() => expect(p.saved(id)).toEqual(['u:one', 'a:re one', 'u:two', 'a:half and whole']));
});

it('nothing more is written before the page closes: it is tried then', async () => {
    const p = await page();
    const id = await asked(p, 'one');
    const { adapter } = p.manager, save = adapter.save.bind(adapter);
    adapter.save = async () => { throw new Error('out of reach'); };
    p.viewport.appendMessage({ id: 'note', role: 'user', content: 'a note', timestamp: 2 });
    await tick(20);
    await p.open(null);
    await tick(20);
    adapter.save = save;
    window.dispatchEvent(new Event('pagehide'));
    await until(() => expect(p.saved(id)).toEqual(['u:one', 'a:re one', 'u:a note']));
});
