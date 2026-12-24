// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { closePages, page, tick, until } from './bench.js';

afterEach(() => { closePages(); vi.restoreAllMocks(); });

describe('A. a reply ends in the background', () => {
    it('left during its reply: the request goes on, and all of it is saved in ITS conversation', async () => {
        const p = await page();
        p.send('one'); await until(() => expect(p.replies).toHaveLength(1));
        const first = p.controller.pendingId ?? p.controller.activeId!;
        await p.replies[0]!.text('Once '); await tick();
        await p.open(null);
        expect(p.replies[0]!.cut).toBe(false);
        await p.replies[0]!.text('upon a time.'); await p.replies[0]!.end();
        await until(() => expect(p.saved(first)).toEqual(['u:one', 'a:Once upon a time.']));
        expect(p.seen()).toEqual([]);
        expect(p.disk.size).toBe(1);
    });

    it('is saved while it is written, too', async () => {
        const p = await page({ manager: { saveWhileStreaming: 20 } });
        p.send('one'); await until(() => expect(p.replies).toHaveLength(1));
        await p.replies[0]!.text('a'); await tick();
        const id = p.controller.activeId!;
        await p.open(null);
        await p.replies[0]!.text('b');
        // On the disk it is a reply the page cut: what a reload must find.
        await until(() => expect(p.saved(id)).toEqual(['u:one', 'a:ab!page']));
        await p.replies[0]!.text('c'); await p.replies[0]!.end();
        await until(() => expect(p.saved(id)).toEqual(['u:one', 'a:abc']));
    });

    it('back during it: what was written, then what comes, nothing twice; Stop stops it', async () => {
        const p = await page();
        p.send('one'); await until(() => expect(p.replies).toHaveLength(1));
        await p.replies[0]!.text('A'); await tick();
        const id = p.controller.activeId!;
        await p.open(null); await p.replies[0]!.text('B');
        await p.open(id);
        expect(p.seen()).toEqual(['u:one', 'a:AB~']);
        expect(p.stopShown()).toBe(true);
        await p.replies[0]!.text('C'); await tick(30);
        expect(p.seen()).toEqual(['u:one', 'a:ABC~']);
        expect(p.screen().match(/ABC/g)).toHaveLength(1);
        p.composer().cancel(); await tick();
        expect(p.replies[0]!.cut).toBe(true);
        expect(p.stopShown()).toBe(false);
        await until(() => expect(p.saved(id)).toEqual(['u:one', expect.stringMatching(/^a:ABC/)]));
        expect(p.replies).toHaveLength(1);
    });

    it('back after it: all there, and the chat goes on from it', async () => {
        const p = await page();
        p.send('one'); await until(() => expect(p.replies).toHaveLength(1));
        await tick(); const id = p.controller.activeId!;
        await p.open(null); await p.replies[0]!.text('whole'); await p.replies[0]!.end(); await tick(30);
        await p.open(id);
        expect(p.seen()).toEqual(['u:one', 'a:whole']);
        expect(p.stopShown()).toBe(false);
        p.send('two'); await until(() => expect(p.replies).toHaveLength(2));
        expect(p.replies[1]!.request.messages.filter((m) => m.role !== 'system').map((m) => m.role)).toEqual(['user', 'assistant', 'user']);
        await p.replies[1]!.text('again'); await p.replies[1]!.end();
        await until(() => expect(p.saved(id)).toEqual(['u:one', 'a:whole', 'u:two', 'a:again']));
    });

    it('the tools go on too, and the turn after them', async () => {
        const ran: string[] = [];
        const p = await page({ tools: (c) => c.registerTool({ name: 'look', description: 'x', inputSchema: { type: 'object' } } as never, async (call, _s, ctx) => {
            await tick(20); ran.push(`${call.id}@${ctx?.conversationId === id ? 'its' : 'another'}`); return { toolCallId: call.id, content: 'seen' }; }) });
        let id = '';
        p.send('one'); await until(() => expect(p.replies).toHaveLength(1));
        await tick(); id = p.controller.activeId!;
        await p.replies[0]!.call('c1', 'look'); void p.replies[0]!.end(); await p.open(null);
        await until(() => expect(p.replies).toHaveLength(2));
        await p.replies[1]!.call('c2', 'look'); void p.replies[1]!.end();
        await until(() => expect(p.replies).toHaveLength(3));
        await p.replies[2]!.text('Done.'); await p.replies[2]!.end();
        expect(ran).toEqual(['c1@its', 'c2@its']);
        await until(() => expect(p.saved(id)).toEqual(['u:one', 'a:<look:resolved>|<look:resolved>|Done.']));
    });

    it('left before the request is even sent, and before its conversation is created', async () => {
        const p = await page({ save: 250, client: { keyResolver: async () => { await tick(150); return 'k'; } } });
        p.send('one');
        await p.open(null);
        await until(() => expect(p.replies).toHaveLength(1));
        await p.replies[0]!.text('late'); await p.replies[0]!.end();
        await until(() => expect([...p.disk.values()].map((c) => p.saved(c.id))).toEqual([['u:one', 'a:late']]));
        expect(p.controller.activeId).toBeNull();
        // The app is told of a conversation it should show: not of this one, the person has left it.
        expect(p.created).toEqual([]);
    });

    it('a reply that fails there keeps its error, and says nothing to the chat on screen', async () => {
        const p = await page(); vi.spyOn(console, 'warn').mockImplementation(() => {});
        p.send('one'); await until(() => expect(p.replies).toHaveLength(1)); await p.replies[0]!.text('half'); await tick();
        const id = p.controller.activeId!;
        await p.open(null); await p.replies[0]!.fail();
        await until(() => expect(p.saved(id)).toEqual(['u:one', 'a:half|<error>']));
        expect(p.events).toEqual(['start', 'aborted*']);
        expect(p.status(id)).toBe('unread');
    });

    it('turned off, it is as in 1.x: cut, saved as it stood', async () => {
        const p = await page({ manager: { backgroundReplies: false } });
        p.send('one'); await until(() => expect(p.replies).toHaveLength(1)); await p.replies[0]!.text('half'); await tick();
        const id = p.controller.activeId!;
        await p.open(null); await tick(20);
        expect(p.replies[0]!.cut).toBe(true);
        expect(p.saved(id)).toEqual(['u:one', 'a:half!page']);
        expect(p.events).toEqual(['start', 'aborted']);
        expect(p.status(id)).toBeNull();
    });
});
