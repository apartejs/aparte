// @vitest-environment jsdom
/**
 * A whole page goes (a route): its client is stopped and its chat let go of, in one breath. The wrappers stop the client of the
 * page as it unmounts, and React runs a parent's cleanup before its children's. Nobody pressed Stop.
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import '../../index.js';
import { aparteGlobalConfig, sessionOf } from '../../index.js';
import { AparteChatHost } from '../aparte-chat-host.js';
import { AparteClient } from '../../client/aparte-client.js';
import { configFor, type Reply } from '../../client/__tests__/chat-page.js';
import { AparteConversationManager } from '../../conversations/conversation-manager.js';
import { Disk, settle } from '../../conversations/__tests__/saved-pages.js';
import type { AparteChatViewport } from '../../components/viewport/aparte-chat-viewport.js';
import type { AparteMessage } from '../../types/models.js';

const undo: (() => void)[] = [];
beforeEach(() => { vi.spyOn(console, 'warn').mockImplementation(() => {}); });
afterEach(() => { for (const u of undo.splice(0).reverse()) u(); document.body.innerHTML = ''; vi.restoreAllMocks(); });

async function space() {
    const disk = new Disk(), replies: Reply[] = [], ran: string[] = [];
    const own = configFor([], replies, ran), config = aparteGlobalConfig;
    config.registerAIProvider(own.getAIProvider('p')!);
    config.setModelConfig({ defaultProvider: 'p', defaultModel: 'm' });
    config.setTransport(own.getTransport());
    for (const tool of own.getTools()) config.registerTool(tool, own.getToolHandler(tool.name)!);
    undo.push(() => config.reset());
    const manager = new AparteConversationManager(disk.adapter() as never);
    await manager.init();
    config.setConversationManager(manager);
    /** A page: its client and its chat. `leave()`: as React unmounts it, the parent's cleanup first. */
    const page = (id: string, conversationId: string | null = null) => {
        const client = new AparteClient({ config });
        client.start();
        const el = document.createElement('div');
        el.id = id;
        el.setAttribute('data-aparte-chat', '');
        const viewport = document.createElement('aparte-chat-viewport') as AparteChatViewport;
        (el as unknown as { viewport: unknown }).viewport = viewport;
        const composer = document.createElement('aparte-composer');
        composer.setAttribute('target', el.id);
        el.append(viewport, composer, document.createElement('aparte-elicitation'));
        document.body.append(el);
        const state = { list: [] as AparteMessage[] };
        const host = new AparteChatHost({
            hostId: el.id, host: el, viewport, setMessages: (l: AparteMessage[]) => { state.list = l; }, getMessages: () => state.list,
            afterRender: (run: () => void) => { queueMicrotask(run); }, onMessagesChange: () => { /* nobody holds it */ }, resetComposer: () => { /* nothing typed */ },
        } as never, { conversationId } as never);
        const off = host.bind();
        let here = true;
        const leave = (): void => { if (!here) return; here = false; el.remove(); client.stop(); off(); };
        undo.push(leave);
        return { el, host, leave, asks: () => sessionOf(el)?.getSnapshot().waiting.map((w) => w.id) ?? [] };
    };
    return { disk, replies, ran, page };
}

it.each([['with the question open', 'open'], ['right after the yes', 'yes'], ['once the first of two is paid', 'paid']] as const)('the page goes %s: what is still to answer is asked on return', async (_when, at) => {
    const w = await space();
    const first = w.page('one');
    await settle(20);
    first.el.dispatchEvent(new CustomEvent('aparte-send', { bubbles: true, composed: true, detail: { content: 'buy', targetId: 'one' } }));
    await vi.waitFor(() => expect(w.replies).toHaveLength(1));
    w.replies[0]!.say('I pay. ');
    w.replies[0]!.tool('c1');
    if (at === 'paid') w.replies[0]!.tool('c2');
    w.replies[0]!.end();
    await vi.waitFor(() => expect(first.asks()).toEqual(['c1']));
    await settle(30);
    const id = first.host.getConversationId()!;
    if (at !== 'open') {
        w.disk.slow = 60;
        void sessionOf(first.el)!.answer('c1', { action: 'accept' });
        if (at === 'paid') await vi.waitFor(() => expect(w.ran).toEqual(['c1']), { interval: 1 });
        else await settle(10);
    }
    first.leave();
    await settle(400);
    w.disk.slow = 0;
    const again = w.page('two', id);
    await settle(80);
    expect([w.ran, again.asks()]).toEqual(at === 'paid' ? [['c1'], ['c2']] : [[], ['c1']]);
});
