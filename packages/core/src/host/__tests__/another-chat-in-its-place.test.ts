// @vitest-environment jsdom
/**
 * A chat in a panel is enlarged: the app draws another chat on the same conversation, in the same render, so the first is let go
 * of and the second opens the conversation in the same breath. The reply that was cut is still unwinding: what it left (a
 * question, a server's pause, a payment at work) is for the new chat to go on with.
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import '../../index.js';
import { aparteGlobalConfig, sessionOf } from '../../index.js';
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

async function space(server: boolean) {
    const disk = new Disk(), replies: Reply[] = [], ran: string[] = [];
    const own = configFor([], replies, ran), config = aparteGlobalConfig;
    config.registerAIProvider(own.getAIProvider('p')!);
    config.setModelConfig({ defaultProvider: 'p', defaultModel: 'm' });
    config.setTransport(own.getTransport());
    for (const tool of own.getTools()) config.registerTool(tool, own.getToolHandler(tool.name)!);
    // A payment that takes its time, and does not hear that the chat went.
    config.registerTool({ name: 'slow', description: 'Slow', inputSchema: { type: 'object', properties: {} }, needsApproval: true }, async (call) => { ran.push(call.id); await settle(5000); return { toolCallId: call.id, content: 'paid' }; });
    undo.push(() => config.reset());
    const manager = new AparteConversationManager(disk.adapter() as never);
    await manager.init();
    config.setConversationManager(manager);
    const streamRunner = async (run: AparteStreamRunOptions) => {
        const emit = run.emitter as (e: object) => void;
        for (const e of [{ type: 'run-start' }, { type: 'tool-start', toolCallId: 'c1', name: 'pay', input: {} }, { type: 'tool-awaiting-approval', toolCallId: 'c1', name: 'pay', input: {} },
            { type: 'run-suspended', ticket: 'T', pending: [{ toolCallId: 'c1', name: 'pay', input: {}, reason: 'approval' }] }]) emit(e);
        return undefined;
    };
    const client = new AparteClient({ config, ...(server ? { streamRunner: streamRunner as never } : {}) });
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
        return { el, host, unmount, asks: () => sessionOf(el)!.getSnapshot().waiting.map((w) => w.id) };
    };
    return { disk, replies, ran, mount };
}

it.each([['a question', 'question'], ['a server’s pause', 'pause'], ['a payment at work', 'work']] as const)('%s, and another chat takes the place of this one in the same render: it is asked there', async (_what, left) => {
    const w = await space(left === 'pause');
    const chat = w.mount('panel');
    await settle(20);
    chat.el.dispatchEvent(new CustomEvent('aparte-send', { bubbles: true, composed: true, detail: { content: 'buy', targetId: 'panel' } }));
    if (left !== 'pause') {
        await vi.waitFor(() => expect(w.replies).toHaveLength(1));
        w.replies[0]!.say('I pay. ');
        w.replies[0]!.tool('c1', {}, left === 'work' ? 'slow' : 'pay');
        w.replies[0]!.end();
    }
    await vi.waitFor(() => expect(chat.asks()).toEqual(['c1']));
    await settle(40);
    if (left === 'work') {
        void sessionOf(chat.el)!.answer('c1', { action: 'accept' });
        await vi.waitFor(() => expect(w.ran).toEqual(['c1']));
        await settle(20);
    }
    const id = chat.host.getConversationId()!;
    chat.unmount();
    const page = w.mount('page', id);
    await settle(150);
    expect(page.asks()).toEqual(['c1']);
});
