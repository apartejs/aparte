/** What a session's tests need around it: conversations on a disk, and a model whose replies the test writes. The same file in each wrapper. */
import { AparteConfig, AparteConversationManager, type AparteChatRequest, type AparteConversation, type AparteMessage } from '@aparte/core';

export interface Reply { cut: boolean; say(text: string): void; tool(id: string): void; end(): void }
export const said = (m: AparteMessage | undefined): string =>
    (m?.role === 'user' ? m.content : (m?.segments ?? []).map((s) => (s as { content?: string }).content ?? '').join('')) ?? '';

export function sessionBench() {
    const disk = new Map<string, string>();
    const manager = new AparteConversationManager({
        loadAll: async () => [...disk.values()].map((row) => JSON.parse(row) as AparteConversation),
        save: async (c: AparteConversation) => { disk.set(c.id, JSON.stringify(c)); },
        delete: async (id: string) => { disk.delete(id); },
    });
    const config = new AparteConfig();
    const replies: Reply[] = [], requests: AparteChatRequest[] = [];
    config.registerAIProvider({ id: 'p', getMetadata: () => ({ id: 'p', name: 'P' }), getModels: () => [{ id: 'm', name: 'M' }], chat: async () => '' } as never);
    config.setModelConfig({ defaultProvider: 'p', defaultModel: 'm' });
    config.setTransport({
        chat: async (_provider: unknown, request: AparteChatRequest) => {
            requests.push(structuredClone(request));
            const reply = { cut: false } as Reply;
            replies.push(reply);
            return new ReadableStream({
                start(out) {
                    reply.say = (delta) => out.enqueue({ type: 'text', delta });
                    reply.tool = (id) => out.enqueue({ type: 'tool_use', id, name: 'pay', input: {} });
                    reply.end = () => { out.enqueue({ type: 'done' }); out.close(); };
                },
                cancel() { reply.cut = true; },
            });
        },
    } as never);
    /** What the disk holds of a conversation, one text per message. */
    const kept = (id: string): string[] => (JSON.parse(disk.get(id) ?? '{"messages":[]}') as AparteConversation).messages.map(said);
    const last = (id: string): AparteMessage | undefined => (JSON.parse(disk.get(id)!) as AparteConversation).messages.at(-1);
    return { disk, manager, config, replies, requests, kept, last };
}
