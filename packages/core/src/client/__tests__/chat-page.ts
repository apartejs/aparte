/** An ordinary page in jsdom: `<aparte-chat>`, its client, its conversations on a disk, and replies the test writes. */
import { vi, expect } from 'vitest';
import '../../index.js';
import { AparteClient, type AparteClientOptions } from '../aparte-client.js';
import type { AparteChat } from '../../components/chat/aparte-chat.js';
import { AparteConfig } from '../../config/aparte-config.js';
import { attachConfig } from '../../config/config-context.js';
import { AparteConversationController } from '../../conversations/conversation-controller.js';
import { AparteConversationManager } from '../../conversations/conversation-manager.js';
import { Disk, settle, words } from '../../conversations/__tests__/saved-pages.js';
import type { AparteChatRequest } from '../../types/chat.js';
import type { AparteMessage } from '../../types/models.js';

export interface Reply { cut: boolean; say(text: string): void; tool(id: string, input?: Record<string, unknown>, name?: string): void; end(): void; fail(): void }
const undo: (() => void)[] = [];
/** After each test. */
export function closePages(): void { for (const u of undo.splice(0).reverse()) u(); document.body.innerHTML = ''; }

export function configFor(requests: AparteChatRequest[], replies: Reply[], ran: string[] = []): AparteConfig {
    const config = new AparteConfig();
    config.registerAIProvider({ id: 'p', getMetadata: () => ({ id: 'p', name: 'P' }), getModels: () => [{ id: 'm', name: 'M' }], chat: async () => '', continueRequest: (request: unknown) => request } as never);
    config.setModelConfig({ defaultProvider: 'p', defaultModel: 'm' });
    config.registerTool({ name: 'pay', description: 'Pay', inputSchema: { type: 'object', properties: {} }, needsApproval: true }, async (call) => { ran.push(call.id); return { toolCallId: call.id, content: 'paid' }; });
    config.setTransport({
        chat: async (_provider: unknown, request: AparteChatRequest) => {
            requests.push(structuredClone(request));
            const reply = { cut: false } as Reply;
            replies.push(reply);
            return new ReadableStream({
                start(out) {
                    reply.say = (delta) => out.enqueue({ type: 'text', delta });
                    reply.tool = (id, input = { euros: 3 }, name = 'pay') => out.enqueue({ type: 'tool_use', id, name, input });
                    reply.end = () => { out.enqueue({ type: 'done' }); out.close(); };
                    reply.fail = () => out.error(new Error('the network went'));
                },
                cancel() { reply.cut = true; },
            });
        },
    } as never);
    return config;
}
export const said = (messages: readonly AparteMessage[]): unknown[] => messages.map((m) => (m.role === 'user' ? m.content : words(m)));

export interface ChatPageOptions { disk?: Disk; kept?: boolean; backgroundReplies?: boolean; client?: AparteClientOptions | false; id?: string; config?: AparteConfig }
export async function chatPage({ disk = new Disk(), kept = true, backgroundReplies = true, client: clientOptions = {}, id = 'a', config: given }: ChatPageOptions = {}) {
    const requests: AparteChatRequest[] = [], replies: Reply[] = [], ran: string[] = [];
    const config = given ?? configFor(requests, replies, ran);
    const chat = document.createElement('aparte-chat') as AparteChat;
    chat.id = id;
    document.body.append(chat);
    attachConfig(chat, config);
    const viewport = chat.viewport!;
    let controller: AparteConversationController | undefined, manager: AparteConversationManager | undefined;
    if (kept) {
        manager = new AparteConversationManager(disk.adapter() as never, { backgroundReplies });
        await manager.init();
        config.setConversationManager(manager);
        controller = new AparteConversationController({
            hostId: id, host: chat,
            getMessages: () => viewport.getMessages(), setMessages: (m) => viewport.setMessages(m), appendMessage: (m) => viewport.appendMessage(m),
            clearMessages: (o) => viewport.clearAll(o), exportTree: () => viewport.exportTree(), importTree: (t) => viewport.importTree(t),
        });
        undo.push(controller.bind());
    }
    let client: AparteClient | undefined;
    if (clientOptions) {
        client = new AparteClient({ config, ...clientOptions });
        client.start();
        undo.push(() => client!.stop());
    }
    await settle();
    /** What the composer sends. Settles with the reply it started. */
    const send = async (content: string): Promise<Reply> => {
        const before = replies.length;
        chat.dispatchEvent(new CustomEvent('aparte-send', { bubbles: true, composed: true, detail: { content, targetId: id } }));
        await vi.waitFor(() => expect(replies).toHaveLength(before + 1));
        await settle();
        return replies.at(-1)!;
    };
    return { disk, config, chat, viewport, controller: controller!, manager: manager!, client: client!, requests, replies, ran, send, shown: () => said(viewport.getMessages()) };
}
