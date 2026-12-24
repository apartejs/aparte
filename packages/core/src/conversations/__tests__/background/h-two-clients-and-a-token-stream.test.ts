// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { AparteChatHost, AparteClient, AparteConfig, attachConfig, sessionOf } from '../../../index.js';
import { closePages, page, tick, until } from './bench.js';

afterEach(() => closePages());
const pay = (ran: string[]) => (c: AparteConfig) => c.registerTool({ name: 'pay', description: 'x', inputSchema: { type: 'object' }, needsApproval: true } as never, async (call) => { ran.push(call.id); return { toolCallId: call.id, content: 'paid' }; });

it('two chats, each with its client: the reply left by one is asked once, in the other, and Stop there stops it', async () => {
    const ran: string[] = [];
    const p = await page({ tools: pay(ran) });
    p.send('one'); await until(() => expect(p.replies).toHaveLength(1)); await tick(); const id = p.controller.activeId!;
    await p.open(null);
    const b = await p.chat('b');
    const own = new AparteConfig(); let sent = 0;
    own.registerAIProvider({ id: 'p', getMetadata: () => ({ id: 'p', name: 'P' }), getModels: () => [{ id: 'm', name: 'M' }], chat: async () => '' } as never);
    own.setModelConfig({ defaultProvider: 'p', defaultModel: 'm' }); own.setConversationManager(p.manager);
    own.setTransport({ chat: async () => { sent++; return new ReadableStream({ start(c) { c.enqueue({ type: 'text', delta: 'from b' }); c.enqueue({ type: 'done' }); c.close(); } }); } } as never);
    attachConfig(b.el, own); const second = new AparteClient({ config: own }); second.start();
    await b.open(id); await p.replies[0]!.call('c1', 'pay'); void p.replies[0]!.end();
    await until(() => expect(b.panel()).toContain('pay')); expect(p.panel()).toBe('');
    expect(b.el.querySelectorAll('[data-aparte-panel]')).toHaveLength(1);
    // Stop is this chat's, whoever runs the reply; then its own client answers.
    b.composer().cancel(); await tick(30);
    expect(ran).toEqual([]); expect(b.panel()).toBe(''); expect(b.stopShown()).toBe(false);
    b.send('and now?'); await until(() => expect(sent).toBe(1)); await tick(30);
    expect(b.seen().at(-1)).toBe('a:from b');
    await until(() => expect(p.saved(id).at(-1)).toBe('a:from b'));
    second.stop(); b.unbind();
});

it('sessionOf(chat) is the conversation shown; a compactor asked out of sight reads the hidden one', async () => {
    const read: string[][] = [];
    const p = await page({ tools: (c) => c.setCompactor({ compact: async () => ({ ok: true, skipped: true }), beforeSend: async ({ target }: any) => { read.push(target.getMessages().map((m: any) => m.content)); return false; } } as never) });
    p.send('one'); await until(() => expect(p.replies).toHaveLength(1)); await tick(); const id = p.controller.activeId!; const first = sessionOf(p.el);
    p.type('then'); await p.open(null); p.send('two'); await until(() => expect(p.replies).toHaveLength(2)); await tick();
    expect(sessionOf(p.el)).not.toBe(first); expect(sessionOf(p.el)!.getMessages()).toHaveLength(2);
    await p.replies[0]!.end(); await until(() => expect(read).toHaveLength(3));
    expect(read[2]!.filter(Boolean)).toEqual(['one', 'then']);
    await p.open(id); expect(sessionOf(p.el)).toBe(first);
});

describe('streamTokens', () => {
    /** A framework's chat, whose reply is written from a stream of the app's. */
    async function streaming() {
        const { AparteConversationManager } = await import('../../../index.js');
        const disk = new Map<string, any>();
        const manager = new AparteConversationManager({ loadAll: async () => [], save: async (c: any) => { disk.set(c.id, structuredClone(c)); }, delete: async () => {} } as never);
        await manager.init();
        const config = new AparteConfig();
        config.setConversationManager(manager);
        const el = document.createElement('div');
        el.id = 'w';
        el.setAttribute('data-aparte-chat', '');
        const viewport = document.createElement('aparte-chat-viewport');
        viewport.setAttribute('framework-managed', '');
        el.append(viewport);
        document.body.append(el);
        let list: any[] = [];
        const host = new AparteChatHost({
            host: el, hostId: 'w', viewport, getMessages: () => list, setMessages: (m: any[]) => { list = m; }, afterRender: (run: () => void) => { setTimeout(run, 0); },
        } as never, { config });
        host.bind();
        await tick();
        const events: string[] = [];
        for (const n of ['start', 'done', 'aborted']) el.addEventListener(`aparte-message-${n}`, (e) => events.push(n + ((e as CustomEvent).detail.switched ? '*' : '')));
        el.dispatchEvent(new CustomEvent('aparte-send', { bubbles: true, detail: { content: 'one', targetId: 'w' } }));
        await tick(20);
        const chats = host.conversationController!, id = chats.activeId!;
        const queue: (string | null)[] = [];
        let wake = (): void => { /* nobody reads yet */ };
        /** A word of the stream; `null` ends it. */
        const put = async (word: string | null): Promise<void> => { queue.push(word); wake(); await tick(30); };
        async function* words() {
            for (;;) {
                while (queue.length) {
                    const word = queue.shift()!;
                    if (word === null) return;
                    yield word;
                }
                await new Promise<void>((next) => { wake = next; });
            }
        }
        const run = host.streamTokens('r1', words());
        await put('a');
        return { host, chats, id, put, run, events, texts: () => list.map((m) => m.content), saved: () => disk.get(id).messages.map((m: any) => m.content) };
    }

    it('a stream handed to the chat goes on out of sight, into its own conversation', async () => {
        const { host, chats, id, put, run, events, texts, saved } = await streaming();
        await chats.setConversationId(null);
        expect(texts()).toEqual([]);
        await put('b');
        expect(texts()).toEqual([]);
        await put(null);
        await run;
        await tick(30);
        expect(events).toEqual(['start', 'aborted*']);
        expect(saved()).toEqual(['one', 'ab']);
        await chats.setConversationId(id);
        await tick(20);
        expect(texts()).toEqual(['one', 'ab']);
        host.unbind();
    });

    it('`stopTokenStream` stops it once the conversation is open again, and nothing after its end', async () => {
        const { host, chats, id, put, run, texts } = await streaming();
        await chats.setConversationId(null);
        await chats.setConversationId(id);
        expect(host.isStreaming).toBe(true);
        host.stopTokenStream();
        await put('b');
        await run;
        expect(texts()).toEqual(['one', 'a']);
        expect(host.isStreaming).toBe(false);
        host.unbind();
    });
});
