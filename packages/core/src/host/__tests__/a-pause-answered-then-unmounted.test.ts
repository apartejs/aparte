// @vitest-environment jsdom
/**
 * A loop on a server paused on a call; the person says yes (or a tool of the page ends), and the chat a framework mounted is
 * unmounted while the store writes that the answer leaves. It has not left: the server is told, now or once the conversation
 * is opened again.
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import '../../index.js';
import { aparteGlobalConfig, sessionOf } from '../../index.js';
import { AparteChatHost } from '../aparte-chat-host.js';
import { AparteClient } from '../../client/aparte-client.js';
import { configFor } from '../../client/__tests__/chat-page.js';
import type { AparteStreamRunOptions } from '../../client/run-events.js';
import { AparteConversationManager } from '../../conversations/conversation-manager.js';
import { Disk, settle } from '../../conversations/__tests__/saved-pages.js';
import type { AparteChatViewport } from '../../components/viewport/aparte-chat-viewport.js';
import type { AparteMessage } from '../../types/models.js';
import type { AparteToolCallSegment } from '../../types/segments.js';

const undo: (() => void)[] = [];
beforeEach(() => { vi.spyOn(console, 'warn').mockImplementation(() => {}); });
afterEach(() => { for (const u of undo.splice(0).reverse()) u(); document.body.innerHTML = ''; vi.restoreAllMocks(); });

async function space(reason: 'approval' | 'external') {
    const disk = new Disk(), answers: unknown[] = [], ran: string[] = [];
    const own = configFor([], []), config = aparteGlobalConfig;
    config.registerAIProvider(own.getAIProvider('p')!);
    config.setModelConfig({ defaultProvider: 'p', defaultModel: 'm' });
    config.registerTool({ name: 'mail', description: 'Mail', inputSchema: { type: 'object', properties: {} } }, async (call) => { ran.push(call.id); disk.slow = 60; return { toolCallId: call.id, content: 'sent' }; });
    undo.push(() => config.reset());
    const manager = new AparteConversationManager(disk.adapter() as never);
    await manager.init();
    config.setConversationManager(manager);
    const streamRunner = async (run: AparteStreamRunOptions) => {
        const emit = run.emitter as (e: object) => void;
        emit({ type: 'run-start' });
        if (!run.deferral) {
            emit({ type: 'tool-start', toolCallId: 'c1', name: 'mail', input: {} });
            if (reason === 'approval') emit({ type: 'tool-awaiting-approval', toolCallId: 'c1', name: 'mail', input: {} });
            emit({ type: 'run-suspended', ticket: 'T', pending: [{ toolCallId: 'c1', name: 'mail', input: {}, reason }] });
            return undefined;
        }
        answers.push(run.deferral.outcomes);
        for (const e of [{ type: 'tool-resolved', toolCallId: 'c1', result: 'done' }, { type: 'turn-start' }, { type: 'text-delta', delta: 'Done.' }, { type: 'text-flush' }, { type: 'run-done' }]) emit(e);
        return undefined;
    };
    const client = new AparteClient({ config, streamRunner: streamRunner as never });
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
        const row = (): AparteToolCallSegment | undefined => host.getMessages().at(-1)?.segments?.find((s) => s.type === 'tool_call') as AparteToolCallSegment | undefined;
        return { el, host, unmount, row, asks: () => sessionOf(el)!.getSnapshot().waiting.map((w) => w.id) };
    };
    return { disk, answers, ran, mount };
}

it.each(['approval', 'external'] as const)('a pause (%s) answered, the chat unmounted while it is written: the server is told, now or on return', async (reason) => {
    const w = await space(reason);
    const chat = w.mount('one');
    await settle(20);
    chat.el.dispatchEvent(new CustomEvent('aparte-send', { bubbles: true, composed: true, detail: { content: 'mail them', targetId: 'one' } }));
    if (reason === 'approval') {
        await vi.waitFor(() => expect(chat.asks()).toEqual(['c1']));
        await settle(30);
        w.disk.slow = 60;
        void sessionOf(chat.el)!.answer('c1', { action: 'accept' });
        await vi.waitFor(() => expect(chat.row()?.deferred).toBeUndefined(), { interval: 1 });
    } else {
        await vi.waitFor(() => expect(chat.row()).toMatchObject({ status: 'resolved' }), { interval: 1 });
    }
    const id = chat.host.getConversationId()!;
    chat.unmount();
    await settle(400);
    w.disk.slow = 0;
    const again = w.mount('two', id);
    await settle(80);
    for (const one of again.asks()) await sessionOf(again.el)!.answer(one, { action: 'accept' });
    await settle(80);
    expect(w.answers).toHaveLength(1);
    if (reason === 'external') expect(w.ran).toEqual(['c1']);
});
