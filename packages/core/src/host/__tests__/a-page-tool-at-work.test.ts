// @vitest-environment jsdom
/**
 * One client for the app (at its root), a server's loop, and a tool of the page at work (an export). The panel is enlarged: another
 * chat takes its place, in the same render or after both were there for a moment. The tool is not run again, and the server hears of it.
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import '../../index.js';
import { aparteGlobalConfig, sessionOf } from '../../index.js';
import { AparteChatHost } from '../aparte-chat-host.js';
import { AparteClient } from '../../client/aparte-client.js';
import type { AparteStreamRunOptions } from '../../client/run-events.js';
import { AparteConversationManager } from '../../conversations/conversation-manager.js';
import { Disk, settle } from '../../conversations/__tests__/saved-pages.js';
import type { AparteChatViewport } from '../../components/viewport/aparte-chat-viewport.js';
import type { AparteMessage } from '../../types/models.js';

const undo: (() => void)[] = [];
beforeEach(() => { vi.spyOn(console, 'warn').mockImplementation(() => {}); });
afterEach(() => { for (const u of undo.splice(0).reverse()) u(); document.body.innerHTML = ''; vi.restoreAllMocks(); });

async function space(long: number) {
    const disk = new Disk(), ran: string[] = [], told: unknown[] = [], config = aparteGlobalConfig;
    config.registerTool({ name: 'export', description: 'Export', inputSchema: { type: 'object', properties: {} } }, async (call) => { ran.push(call.id); await settle(long); return { toolCallId: call.id, content: 'exported' }; });
    undo.push(() => config.reset());
    const manager = new AparteConversationManager(disk.adapter() as never);
    await manager.init();
    config.setConversationManager(manager);
    const streamRunner = async (run: AparteStreamRunOptions) => {
        const emit = run.emitter as (e: object) => void;
        emit({ type: 'run-start' });
        if (run.deferral) { told.push(run.deferral.outcomes?.['c1']); for (const e of [{ type: 'tool-resolved', toolCallId: 'c1', result: 'x' }, { type: 'text-delta', delta: 'Done.' }, { type: 'run-done' }]) emit(e); return undefined; }
        emit({ type: 'tool-start', toolCallId: 'c1', name: 'export', input: {} });
        emit({ type: 'run-suspended', ticket: 'T', pending: [{ toolCallId: 'c1', name: 'export', input: {}, reason: 'external' }] });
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
        return { el, host, unmount, asks: () => sessionOf(el)!.getSnapshot().waiting.map((w) => w.id), row: () => host.getMessages().at(-1)?.segments?.find((s) => s.type === 'tool_call') as { status?: string } | undefined };
    };
    return { disk, ran, told, mount };
}

it.each([['in the same render', 0, 0], ['in the same render', 0, 40], ['both there for a moment', 80, 0], ['both there for a moment', 80, 40]] as const)('an export at work, another chat takes the place of this one %s (%i ms), a store that takes %i ms', async (_how, both, slow) => {
    const w = await space(5000);
    const panel = w.mount('panel');
    await settle(20);
    panel.el.dispatchEvent(new CustomEvent('aparte-send', { bubbles: true, composed: true, detail: { content: 'export', targetId: 'panel' } }));
    await vi.waitFor(() => expect(w.ran).toEqual(['c1']));
    await settle(60);
    const id = panel.host.getConversationId()!;
    w.disk.slow = slow;
    let page: ReturnType<typeof w.mount>;
    if (both) { page = w.mount('page', id); await settle(both); panel.unmount(); } else { panel.unmount(); page = w.mount('page', id); }
    await settle(500);
    expect({ told: w.told.length, ran: w.ran, row: page.row()?.status }).toEqual({ told: 1, ran: ['c1'], row: 'resolved' });
});
