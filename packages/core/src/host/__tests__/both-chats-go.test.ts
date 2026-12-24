// @vitest-environment jsdom
/**
 * Two chats are there on one conversation, a question open in the first. Both go in the same breath (a route), in either order:
 * neither goes on for nobody. A third opens the conversation later, and the question is asked there.
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import '../../index.js';
import { aparteGlobalConfig, sessionOf } from '../../index.js';
import { requestUserInput } from '../../elicitation/index.js';
import { AparteChatHost } from '../aparte-chat-host.js';
import { AparteClient } from '../../client/aparte-client.js';
import { configFor, type Reply } from '../../client/__tests__/chat-page.js';
import type { AparteStreamRunOptions } from '../../client/run-events.js';
import { AparteConversationManager } from '../../conversations/conversation-manager.js';
import { Disk, settle } from '../../conversations/__tests__/saved-pages.js';
import type { AparteChatViewport } from '../../components/viewport/aparte-chat-viewport.js';
import type { AparteMessage } from '../../types/models.js';

const undo: (() => void)[] = [];
beforeEach(() => { vi.spyOn(console, 'warn').mockImplementation(() => {}); });
afterEach(() => { for (const u of undo.splice(0).reverse()) u(); document.body.innerHTML = ''; vi.restoreAllMocks(); });

async function space(kind: 'own' | 'approval' | 'page tool') {
    const disk = new Disk(), replies: Reply[] = [], ran: string[] = [], told: unknown[] = [];
    const own = configFor([], replies, ran), config = aparteGlobalConfig;
    config.registerAIProvider(own.getAIProvider('p')!);
    config.setModelConfig({ defaultProvider: 'p', defaultModel: 'm' });
    config.setTransport(own.getTransport());
    for (const tool of own.getTools()) config.registerTool(tool, own.getToolHandler(tool.name)!);
    config.registerTool({ name: 'book', description: 'Book', inputSchema: { type: 'object', properties: {} } }, async (call, _signal, context) => {
        const answer = await requestUserInput({ message: 'For which day?', target: context!.target!, requestedSchema: { type: 'object', properties: { day: { type: 'string' } } } } as never);
        return { toolCallId: call.id, content: JSON.stringify(answer) };
    });
    undo.push(() => config.reset());
    const manager = new AparteConversationManager(disk.adapter() as never);
    await manager.init();
    config.setConversationManager(manager);
    const name = kind === 'approval' ? 'pay' : 'book', reason = kind === 'approval' ? 'approval' : 'external';
    const streamRunner = async (run: AparteStreamRunOptions) => {
        const emit = run.emitter as (e: object) => void;
        emit({ type: 'run-start' });
        if (run.deferral) { told.push(run.deferral.outcomes); for (const e of [{ type: 'tool-resolved', toolCallId: 'c1', result: 'ok' }, { type: 'run-done' }]) emit(e); return undefined; }
        for (const e of [{ type: 'tool-start', toolCallId: 'c1', name, input: {} }, ...(kind === 'approval' ? [{ type: 'tool-awaiting-approval', toolCallId: 'c1', name, input: {} }] : []),
            { type: 'run-suspended', ticket: 'T', pending: [{ toolCallId: 'c1', name, input: {}, reason }] }]) emit(e);
        return undefined;
    };
    const client = new AparteClient({ config, ...(kind === 'own' ? {} : { streamRunner: streamRunner as never }) });
    client.start();
    undo.push(() => client.stop());
    const mount = (id: string, conversationId: string | null = null) => {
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
        const unmount = (): void => { if (!here) return; here = false; el.remove(); off(); };
        undo.push(unmount);
        return { el, host, unmount, asks: () => sessionOf(el)!.getSnapshot().waiting.length };
    };
    return { disk, replies, ran, told, mount };
}

it.each((['own', 'approval', 'page tool'] as const).flatMap((kind) => (['the first, then the second', 'the second, then the first'] as const).map((order) => [kind, order] as const)))('a question (%s), both chats go, %s: it is asked in the next one', async (kind, order) => {
    const w = await space(kind);
    const first = w.mount('first');
    await settle(20);
    first.el.dispatchEvent(new CustomEvent('aparte-send', { bubbles: true, composed: true, detail: { content: 'buy', targetId: 'first' } }));
    if (kind === 'own') {
        await vi.waitFor(() => expect(w.replies).toHaveLength(1));
        w.replies[0]!.tool('c1');
        w.replies[0]!.end();
    }
    await vi.waitFor(() => expect(first.asks()).toBe(1));
    await settle(60);
    const id = first.host.getConversationId()!;
    const second = w.mount('second', id);
    await settle(80);
    for (const chat of order.startsWith('the first') ? [first, second] : [second, first]) chat.unmount();
    await settle(200);
    const third = w.mount('third', id);
    await settle(150);
    expect({ asked: third.asks(), told: w.told, ran: w.ran.length }).toEqual({ asked: 1, told: [], ran: 0 });
});
