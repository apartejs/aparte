// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { closePages, page, tick, until } from './bench.js';

afterEach(() => { closePages(); vi.restoreAllMocks(); });
type Page = Awaited<ReturnType<typeof page>>;
const ask = async (p: Page, text: string) => {
    const n = p.replies.length;
    p.send(text); await until(() => expect(p.replies).toHaveLength(n + 1)); await tick();
    return { id: p.controller.activeId!, reply: p.replies[n]! };
};

describe('D. several conversations at once', () => {
    it('three answer together, each into its own', async () => {
        const p = await page();
        const all = [] as Awaited<ReturnType<typeof ask>>[];
        for (const t of ['one', 'two', 'three']) { all.push(await ask(p, t)); if (t !== 'three') await p.open(null); }
        for (const x of ['a', 'b', 'c']) for (const [i, c] of all.entries()) await c.reply.text(`${i}${x} `);
        await all[2]!.reply.end(); await all[0]!.reply.end(); await all[1]!.reply.end();
        await until(() => expect(all.map((c) => p.saved(c.id))).toEqual([['u:one', 'a:0a 0b 0c '], ['u:two', 'a:1a 1b 1c '], ['u:three', 'a:2a 2b 2c ']]));
        expect(p.seen()).toEqual(['u:three', 'a:2a 2b 2c ']);
        expect(all.map((c) => p.status(c.id))).toEqual(['unread', 'unread', null]);
    });

    it('back and forth, ten times during the replies: nothing twice, nothing missing', async () => {
        const p = await page({ manager: { saveWhileStreaming: 15 } });
        const one = await ask(p, 'one'); await p.open(null); const two = await ask(p, 'two');
        let t1 = '', t2 = '';
        for (let i = 0; i < 10; i++) {
            await p.open(i % 2 ? two.id : one.id);
            await one.reply.text(`${i},`); t1 += `${i},`; await two.reply.text(`${i};`); t2 += `${i};`;
            expect(p.seen()).toEqual(i % 2 ? ['u:two', `a:${t2}~`] : ['u:one', `a:${t1}~`]);
        }
        await one.reply.end(); await two.reply.end();
        await until(() => expect([p.saved(one.id), p.saved(two.id)]).toEqual([['u:one', `a:${t1}`], ['u:two', `a:${t2}`]]));
    });

    it('two hidden replies being saved do not make their rows trade places', async () => {
        const p = await page({ manager: { saveWhileStreaming: 10 } });
        const one = await ask(p, 'one'); await p.open(null); await tick(5); const two = await ask(p, 'two'); await p.open(null);
        const orders: string[] = []; p.manager.subscribe(() => { const o = p.manager.activeConversations.map((c) => c.title).join(); if (o !== orders.at(-1)) orders.push(o); });
        for (let i = 0; i < 8; i++) { await one.reply.text('x'); await tick(14); await two.reply.text('y'); await tick(14); }
        expect(p.saved(one.id)[1]).toMatch(/^a:xxxx/);
        expect(orders).toEqual(['two,one']);
        await one.reply.end(); await until(() => expect(orders).toEqual(['two,one', 'one,two']));
    });

    it('deleted while it answers: the request is cut and nothing comes back', async () => {
        const p = await page({ manager: { saveWhileStreaming: 10 } });
        const one = await ask(p, 'one'); await one.reply.text('x'); await p.open(null);
        await p.manager.delete(one.id); await tick(40);
        expect(one.reply.cut).toBe(true);
        expect(p.disk.has(one.id)).toBe(false); expect(p.manager.conversations).toHaveLength(0);
        expect(p.status(one.id)).toBeNull();
    });

    it('archived while it answers: cut, what came is kept, and it stays archived', async () => {
        const p = await page();
        const one = await ask(p, 'one'); await one.reply.text('x'); await p.open(null);
        await p.manager.archive(one.id); await tick(30);
        expect(one.reply.cut).toBe(true);
        expect(p.saved(one.id)).toEqual(['u:one', 'a:x!page']);
        expect(p.disk.get(one.id).archivedAt).toBeTruthy();
    });

    it('renamed while it answers: the name stays', async () => {
        const p = await page();
        const one = await ask(p, 'one'); await p.open(null);
        await p.manager.updateTitle(one.id, 'Mine'); await one.reply.text('x'); await one.reply.end();
        await until(() => expect(p.saved(one.id)).toEqual(['u:one', 'a:x'])); expect(p.disk.get(one.id).title).toBe('Mine');
    });

    it('a second chat of the page opens the conversation the first one left: the same reply, live', async () => {
        const p = await page();
        const one = await ask(p, 'one'); await one.reply.text('x'); await p.open(null);
        const b = await p.chat('b'); await b.open(one.id);
        p.unbind(); // The chat that left it goes: the reply is the other one's by now.
        expect(b.seen()).toEqual(['u:one', 'a:x~']);
        await one.reply.text('y'); expect(b.seen()).toEqual(['u:one', 'a:xy~']);
        expect(b.stopShown()).toBe(true);
        b.composer().cancel(); await tick(); expect(one.reply.cut).toBe(true);
        b.unbind();
    });

    it('a list that is still loading, or read again, does not take a hidden reply for a deleted one', async () => {
        const p = await page({ save: 30 });
        p.send('one'); await until(() => expect(p.replies).toHaveLength(1)); await p.open(null);
        await p.manager.pin('nothing'); p.manager.clearActive();
        await p.replies[0]!.text('x'); expect(p.replies[0]!.cut).toBe(false); await p.replies[0]!.end();
        await until(() => expect([...p.disk.values()].map((c) => p.saved(c.id))).toEqual([['u:one', 'a:x']]));
    });

    it('a new chat during a first message still being created makes a conversation of its own', async () => {
        const p = await page({ save: 60 });
        p.send('one'); await tick(0); await p.open(null); p.send('two');
        await until(() => expect(p.replies).toHaveLength(2));
        await p.replies[0]!.text('1'); await p.replies[1]!.text('2'); await p.replies[0]!.end(); await p.replies[1]!.end();
        await until(() => expect([...p.disk.values()].map((c) => p.saved(c.id)).sort()).toEqual([['u:one', 'a:1'], ['u:two', 'a:2']]));
        expect(p.seen()).toEqual(['u:two', 'a:2']);
    });

    it('a server that serves one turn at a time: the host says queued, and it stays said', async () => {
        const p = await page(); const { tellConversationStatus } = await import('../../conversation-status.js');
        await ask(p, 'one'); await p.open(null); const two = await ask(p, 'two');
        tellConversationStatus(two.id, 'queued');
        await p.open(null); expect(p.status(two.id)).toBe('queued');
        tellConversationStatus(two.id, 'running'); await two.reply.end(); await until(() => expect(p.status(two.id)).toBe('unread'));
    });
});

describe('E. the page goes, or the chat does', () => {
    it('given another manager meanwhile, a hidden reply is still saved where it lives', async () => {
        const { AparteConversationManager } = await import('../../../index.js');
        const p = await page(); const one = await ask(p, 'one'); await p.open(null);
        const other = new Map<string, any>();
        const next = new AparteConversationManager({ loadAll: async () => [], save: async (c: any) => { other.set(c.id, structuredClone(c)); }, delete: async () => {} } as never); await next.init();
        p.config.setConversationManager(next); p.controller.followConfig();
        await one.reply.text('x'); await one.reply.end();
        await until(() => expect(p.saved(one.id)).toEqual(['u:one', 'a:x'])); expect(other.size).toBe(0);
    });

    it('closing the page saves every hidden reply as it stands', async () => {
        const p = await page();
        const one = await ask(p, 'one'); await one.reply.text('x'); await p.open(null); const two = await ask(p, 'two'); await two.reply.text('y'); await p.open(null);
        window.dispatchEvent(new Event('pagehide')); await tick();
        expect([p.saved(one.id), p.saved(two.id)]).toEqual([['u:one', 'a:x!page'], ['u:two', 'a:y!page']]);
    });

    it('the chat unmounted: its hidden replies are cut and saved, cut by the page', async () => {
        const p = await page();
        const one = await ask(p, 'one'); await one.reply.text('x'); await p.open(null);
        p.unbind(); await tick(20);
        expect(one.reply.cut).toBe(true); expect(p.saved(one.id)).toEqual(['u:one', 'a:x!page']); expect(p.status(one.id)).toBeNull();
    });

    it('the client stopped: everything stops', async () => {
        const p = await page();
        const one = await ask(p, 'one'); await one.reply.text('x'); await p.open(null);
        p.client.stop(); await tick(20);
        expect(one.reply.cut).toBe(true); await until(() => expect(p.saved(one.id)[1]).toMatch(/^a:x/));
    });
});

describe('G. what is kept', () => {
    it('ten replies ended out of sight: nothing of them is held but the list\'s record', async () => {
        const { liveOf } = await import('../../live-conversations.js');
        const p = await page();
        for (let i = 0; i < 10; i++) { await ask(p, `q${i}`); await p.open(null); }
        const kept = (): number => p.manager.conversations.filter((c) => liveOf(p.manager, c.id)).length;
        expect(kept()).toBe(10);
        for (const r of p.replies) { await r.text('x'); await r.end(); }
        await until(() => expect(kept()).toBe(0));
        expect(p.manager.conversations.map((c) => p.status(c.id))).toEqual(Array(10).fill('unread'));
    });
    it('a disk that refuses keeps the words: the next save carries them', async () => {
        vi.spyOn(console, 'warn').mockImplementation(() => {});
        const p = await page();
        const one = await ask(p, 'one'); await p.open(null);
        const real = p.manager.adapter.save; let down = true;
        p.manager.adapter.save = async (c) => { if (down) throw new Error('disk'); return real(c); };
        await one.reply.text('x'); await one.reply.end(); await tick(20);
        await p.open(one.id); expect(p.seen()).toEqual(['u:one', 'a:x']);
        down = false; p.send('two'); await until(() => expect(p.saved(one.id)).toContain('a:x'));
    });
});
