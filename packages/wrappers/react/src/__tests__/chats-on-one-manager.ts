/** Two saved conversations, one manager, and pages whose replies the test writes. */
import { AparteClient, AparteConfig, AparteConversationManager } from '@aparte/core';
import type { AparteComposer, AparteMessage } from '@aparte/core';

const said = (m: AparteMessage) => (m.segments ?? []).map((s) => (s as { content?: string }).content ?? '').join('') || m.content;

export async function setup() {
    const rows = new Map<string, string>();
    for (const id of ['X', 'Y']) rows.set(id, JSON.stringify({ id, title: id, createdAt: 1, updatedAt: 1, messages: [{ id: id + '0', role: 'user', content: 'start ' + id, timestamp: 1 }] }));
    const manager = new AparteConversationManager({
        loadAll: async () => [...rows.values()].map((r) => JSON.parse(r)), save: async (c) => { rows.set(c.id, JSON.stringify(c)); }, delete: async () => {},
    }, { saveWhileStreaming: false });
    await manager.init();
    const page = () => {
        const config = new AparteConfig();
        const replies: { say(t: string): void; end(): void }[] = [];
        config.registerAIProvider({ id: 'p', getMetadata: () => ({ id: 'p', name: 'P' }), getModels: () => [{ id: 'm', name: 'M' }], chat: async () => '' } as never);
        config.setModelConfig({ defaultProvider: 'p', defaultModel: 'm' });
        config.setKeyProvider(() => 'k');
        config.setTransport({ chat: async () => new ReadableStream({ start(c) { replies.push({ say: (delta) => c.enqueue({ type: 'text', delta }), end: () => { c.enqueue({ type: 'done' }); c.close(); } }); } }) } as never);
        config.setConversationManager(manager);
        config.setQueueWhileStreaming(true);
        const client = new AparteClient({ config });
        client.start();
        return { config, replies, client };
    };
    const disk = (id: string) => (JSON.parse(rows.get(id)!) as { messages: AparteMessage[] }).messages.map(said);
    return { page, disk, manager };
}
/** A chat of the page, as a person uses it. */
export const chatIn = (root: Element) => {
    const composer = root.querySelector('aparte-composer') as unknown as AparteComposer;
    return {
        composer,
        send: (text: string) => { composer.setValue(text); composer.submit(); },
        shown: () => [...root.querySelectorAll('aparte-chat-bubble')].map((b) => b.getAttribute('message-id')),
        text: () => root.textContent ?? '',
        open: (id: string) => window.dispatchEvent(new CustomEvent('aparte-conversation-select', { detail: { id, targetId: root.id } })),
    };
};
