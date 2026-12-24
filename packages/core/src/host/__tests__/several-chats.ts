/** A page with several chats, as a wrapper mounts them, on one manager whose store outlives them, and a scripted model. */
import { vi } from 'vitest';
import '../../index.js';
import { aparteGlobalConfig, sessionOf } from '../../index.js';
import { AparteClient } from '../../client/aparte-client.js';
import { configFor, type Reply } from '../../client/__tests__/chat-page.js';
import type { AparteStreamRunOptions } from '../../client/run-events.js';
import type { AparteChatViewport } from '../../components/viewport/aparte-chat-viewport.js';
import { AparteConversationManager } from '../../conversations/conversation-manager.js';
import { Disk, settle } from '../../conversations/__tests__/saved-pages.js';
import type { AparteMessage } from '../../types/models.js';
import { AparteChatHost } from '../aparte-chat-host.js';

const undo: (() => void)[] = [];
/** After each test. */
export function closeSpaces(): void { for (const u of undo.splice(0).reverse()) u(); document.body.innerHTML = ''; }

/** `server`: a server's loop answers, told by `run` and given what each tool of the page gave. `own`: each chat comes and goes with a client of its own. */
export interface SpaceOptions { server?(run: AparteStreamRunOptions, emit: (event: object) => void): Promise<void> | void; own?: boolean }
export async function several({ server, own = false }: SpaceOptions = {}) {
    const disk = new Disk(), replies: Reply[] = [], ran: string[] = [];
    const scripted = configFor([], replies, ran), config = aparteGlobalConfig;
    config.registerAIProvider(scripted.getAIProvider('p')!);
    config.setModelConfig({ defaultProvider: 'p', defaultModel: 'm' });
    config.setTransport(scripted.getTransport());
    for (const tool of scripted.getTools()) config.registerTool(tool, scripted.getToolHandler(tool.name)!);
    // It takes its time, and does not hear that the chat went.
    config.registerTool({ name: 'slow', description: 'Slow', inputSchema: { type: 'object', properties: {} }, needsApproval: true }, async (call) => { ran.push(call.id); await settle(5000); return { toolCallId: call.id, content: 'paid' }; });
    undo.push(() => config.reset());
    const manager = new AparteConversationManager(disk.adapter() as never);
    await manager.init();
    config.setConversationManager(manager);
    const start = (): AparteClient => {
        const client = new AparteClient({ config, ...(server ? { streamRunner: (async (run: AparteStreamRunOptions) => { await server(run, run.emitter as (event: object) => void); return undefined; }) as never } : {}) });
        client.start();
        return client;
    };
    if (!own) { const client = start(); undo.push(() => client.stop()); }
    const mount = (id: string, conversationId: string | null = null) => {
        const el = document.createElement('div');
        el.id = id;
        el.setAttribute('data-aparte-chat', '');
        const viewport = document.createElement('aparte-chat-viewport') as AparteChatViewport;
        (el as unknown as { viewport: unknown }).viewport = viewport;
        const composer = document.createElement('aparte-composer');
        composer.setAttribute('target', id);
        el.append(viewport, composer, document.createElement('aparte-elicitation'));
        document.body.append(el);
        const state = { list: [] as AparteMessage[] };
        const host = new AparteChatHost({
            hostId: id, host: el, viewport, setMessages: (list: AparteMessage[]) => { state.list = list; }, getMessages: () => state.list,
            afterRender: (run: () => void) => { queueMicrotask(run); }, onMessagesChange: () => { /* nobody holds it */ }, resetComposer: () => { /* nothing typed */ },
        } as never, { conversationId } as never);
        const off = host.bind();
        // After the chat: a framework runs a child's effects before those of the page that holds it.
        const client = own ? start() : null;
        let here = true;
        // And the page's cleanup before its child's.
        const unmount = (): void => { if (!here) return; here = false; el.remove(); client?.stop(); off(); };
        undo.push(unmount);
        return {
            el, host, unmount, client,
            id: () => host.getConversationId()!,
            asks: () => sessionOf(el)!.getSnapshot().waiting.map((w) => w.id),
            answer: (id: string, action: 'accept' | 'decline' = 'accept') => sessionOf(el)!.answer(id, { action }),
            row: (id: string) => host.getMessages().at(-1)!.segments!.find((s) => s.type === 'tool_call' && (s as unknown as { toolCall: { id: string } }).toolCall.id === id) as { status?: string } | undefined,
            words: () => (host.getMessages().at(-1)!.segments ?? []).filter((s) => s.type === 'text').map((s) => (s as { content: string }).content).join(''),
            send: (content: string) => { el.dispatchEvent(new CustomEvent('aparte-send', { bubbles: true, composed: true, detail: { content, targetId: id } })); },
        };
    };
    type Chat = ReturnType<typeof mount>;
    /** Asks in `chat`, whose reply says a word and calls a tool that waits for a yes. */
    const buy = async (chat: Chat, tool = 'pay'): Promise<void> => {
        chat.send('buy');
        await vi.waitFor(() => { if (replies.length !== 1) throw new Error('no request yet'); });
        replies[0]!.say('I pay. ');
        replies[0]!.tool('c1', {}, tool);
        replies[0]!.end();
        await vi.waitFor(() => { if (chat.asks()[0] !== 'c1') throw new Error('nothing is asked yet'); });
        await settle(40);
    };
    return { disk, manager, config, replies, ran, mount, buy, start };
}
