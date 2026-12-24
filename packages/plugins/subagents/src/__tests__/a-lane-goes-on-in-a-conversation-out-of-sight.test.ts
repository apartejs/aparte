// @vitest-environment jsdom
/**
 * A conversation left while its sub-agent works: the sub-agent's line goes on with the reply, is live
 * when the person comes back, and is saved whole.
 */
import { afterEach, expect, it, vi } from 'vitest';
import {
    AparteClient, AparteConfig, AparteConversationController, AparteConversationManager, attachConfig,
    type AparteChat, type AparteConversation, type AparteMessage, type AparteStreamRunEvent,
} from '@aparte/core';
import { setupSubagents, type AparteSubagentSegment } from '../index.js';

const undo: (() => void)[] = [];
afterEach(() => { for (const u of undo.splice(0).reverse()) u(); document.body.replaceChildren(); });
const tick = (ms = 25): Promise<void> => new Promise((done) => { setTimeout(done, ms); });

/** `status:words` of the sub-agent in the reply. */
const lane = (messages: readonly AparteMessage[]): string => {
    const { subagent } = messages[1]!.segments!.find((s) => 'subagent' in s) as AparteSubagentSegment;
    return `${subagent.status}:${(subagent.segments ?? []).map((s) => (s as { content?: string }).content ?? '').join('')}`;
};

async function chatOn(id: string, config: AparteConfig) {
    const chat = document.createElement('aparte-chat') as AparteChat;
    chat.id = id;
    document.body.append(chat);
    attachConfig(chat, config);
    await tick(5);
    const viewport = chat.viewport!;
    const controller = new AparteConversationController({
        hostId: id, host: chat,
        getMessages: () => viewport.getMessages(), setMessages: (m) => viewport.setMessages(m), appendMessage: (m) => viewport.appendMessage(m),
        clearMessages: (o) => viewport.clearAll(o), exportTree: () => viewport.exportTree(), importTree: (t) => viewport.importTree(t),
    });
    undo.push(controller.bind());
    return { chat, viewport, controller };
}

it('goes on out of sight, is live on return, and is saved whole', async () => {
    const disk = new Map<string, AparteConversation>();
    const manager = new AparteConversationManager({
        loadAll: async () => [], save: async (c) => { disk.set(c.id, structuredClone(c)); }, delete: async (id) => { disk.delete(id); },
    });
    await manager.init();
    const config = new AparteConfig();
    config.setConversationManager(manager);
    config.registerAIProvider({ id: 'p', getMetadata: () => ({ id: 'p', name: 'P' }), getModels: () => [{ id: 'm', name: 'M' }], chat: async () => '' } as never);
    config.setModelConfig({ defaultProvider: 'p', defaultModel: 'm' });
    undo.push(setupSubagents({}, config));
    const { chat, viewport, controller } = await chatOn('a', config);
    let emit!: (event: AparteStreamRunEvent) => void, end!: () => void;
    const client = new AparteClient({ config, streamRunner: ((run: { emitter: typeof emit }) => new Promise<void>((done) => { emit = run.emitter; end = done; })) as never });
    client.start();
    undo.push(() => client.stop());

    chat.dispatchEvent(new CustomEvent('aparte-send', { bubbles: true, detail: { content: 'go', targetId: 'a' } }));
    await vi.waitFor(() => expect(emit).toBeTruthy());
    emit({ type: 'run-start' } as AparteStreamRunEvent);
    emit({ type: 'tool-start', toolCallId: 'c1', name: 'delegate', input: {} } as AparteStreamRunEvent);
    emit({ type: 'agent-start', agentId: 'a1', name: 'Reader', toolCallId: 'c1' } as AparteStreamRunEvent);
    emit({ type: 'text-delta', delta: 'one ', agentId: 'a1' } as AparteStreamRunEvent);
    await tick();
    const id = controller.activeId!;

    await controller.setConversationId(null);
    emit({ type: 'text-delta', delta: 'two ', agentId: 'a1' } as AparteStreamRunEvent);
    await tick();
    await controller.setConversationId(id);
    await tick();
    expect(lane(viewport.getMessages())).toBe('running:one two ');

    // Opened in a chat that another client answers: the line goes on there.
    await controller.setConversationId(null);
    const other = new AparteConfig();
    other.setConversationManager(manager);
    undo.push(setupSubagents({}, other));
    const beside = await chatOn('b', other);
    const second = new AparteClient({ config: other });
    second.start();
    undo.push(() => second.stop());
    await beside.controller.setConversationId(id);
    emit({ type: 'text-delta', delta: 'and ', agentId: 'a1' } as AparteStreamRunEvent);
    await tick();
    expect(lane(beside.viewport.getMessages())).toBe('running:one two and ');

    await beside.controller.setConversationId(null);
    emit({ type: 'text-delta', delta: 'three', agentId: 'a1' } as AparteStreamRunEvent);
    emit({ type: 'agent-end', agentId: 'a1', status: 'done', result: 'ok' } as AparteStreamRunEvent);
    emit({ type: 'tool-resolved', toolCallId: 'c1', result: 'ok' } as AparteStreamRunEvent);
    emit({ type: 'run-done' } as AparteStreamRunEvent);
    end();
    await vi.waitFor(() => expect(lane(disk.get(id)!.messages)).toBe('done:one two and three'));
});
