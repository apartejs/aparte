/** Conversations on a disk that answers when the test says so, and a model whose replies the test writes. The same file in each wrapper. */
import { AparteClient, AparteConfig, AparteConversationManager, type AparteChatRequest, type AparteConversation, type AparteMessage } from '@aparte/core';

export interface Reply { cut: boolean; say(text: string): void; tool(id: string, name?: string): void; end(): void }
export const said = (m: AparteMessage | undefined): string =>
    (m?.role === 'user' ? m.content : (m?.segments ?? []).map((s) => (s as { content?: string }).content ?? '').join('') || (m?.content ?? '')) ?? '';

type Step = 'full' | 'save' | 'delete' | 'list';

/** `split`: the list comes without the messages, which are read when a conversation opens. */
export function slowBench({ split = false } = {}) {
    const disk = new Map<string, string>();
    const held = new Map<Step, Promise<void>>();
    let refuse: Step | null = null;
    const rows = (): AparteConversation[] => [...disk.values()].map((row) => JSON.parse(row) as AparteConversation);
    const at = async (step: Step): Promise<void> => {
        await held.get(step);
        if (refuse === step) throw new Error(`the store refuses: ${step}`);
    };
    const adapter = {
        async loadAll() { await at('list'); return rows(); },
        ...(split ? {
            async loadMeta() { await at('list'); return rows().map(({ messages: _m, tree: _t, ...meta }) => meta); },
            async loadFull(id: string) {
                await at('full');
                return rows().find((c) => c.id === id) ?? null;
            },
        } : {}),
        async save(c: AparteConversation) {
            const row = JSON.stringify(c);
            await at('save');
            disk.set(c.id, row);
        },
        async delete(id: string) { await at('delete'); disk.delete(id); },
    };
    /** The store keeps silent at this step, until what this returns is called. */
    const hold = (step: Step): (() => void) => {
        let go!: () => void;
        held.set(step, new Promise<void>((r) => { go = r; }));
        return () => { held.delete(step); go(); };
    };
    const manager = new AparteConversationManager(adapter as never);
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
                    reply.tool = (id, name = 'pay') => out.enqueue({ type: 'tool_use', id, name, input: {} });
                    reply.end = () => { out.enqueue({ type: 'done' }); out.close(); };
                },
                cancel() { reply.cut = true; },
            });
        },
    } as never);
    /** A conversation already on the disk, one text per message: questions and answers in turn. */
    const put = (id: string, ...texts: string[]): string => {
        const messages: AparteMessage[] = texts.map((content, i) => (i % 2 === 0
            ? { id: `${id}-${i}`, role: 'user', content, timestamp: i + 1 }
            : { id: `${id}-${i}`, role: 'assistant', content: '', segments: [{ id: `${id}-${i}-s`, type: 'text', content }], status: 'completed', timestamp: i + 1 } as AparteMessage));
        disk.set(id, JSON.stringify({ id, title: id, createdAt: 1, updatedAt: 1, messages }));
        return id;
    };
    /** What the disk holds of a conversation, one text per message. */
    const kept = (id: string): string[] => (JSON.parse(disk.get(id) ?? '{"messages":[]}') as AparteConversation).messages.map(said);
    const last = (id: string): AparteMessage | undefined => (JSON.parse(disk.get(id)!) as AparteConversation).messages.at(-1);
    const client = new AparteClient({ config });
    return {
        disk, manager, config, replies, requests, kept, last, put, hold, client,
        refuse: (step: Step | null): void => { refuse = step; },
        async open(): Promise<void> { await manager.init(); config.setConversationManager(manager); client.start(); },
    };
}
