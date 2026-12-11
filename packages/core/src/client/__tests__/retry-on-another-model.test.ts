// @vitest-environment jsdom
/**
 * A retry can name the model to answer with: `aparte-retry` carries `modelId` and `providerId`,
 * as `aparte-send` does. The new reply runs on them and says so on `message.model`; without
 * them, a retry runs on the chat's model, as before.
 */
import { describe, it, expect, afterEach, vi } from 'vitest';
import { AparteClient } from '../aparte-client.js';
import { aparteGlobalConfig } from '../../config/index.js';
import type { AparteStreamRunOptions } from '../stream-adapter.js';
import type { AparteMessage, AparteSegment } from '../../types/index.js';

function chatHost() {
    const host = document.createElement('div');
    host.id = 'host';
    document.body.appendChild(host);
    const messages: AparteMessage[] = [];
    const byId = (id: string) => messages.find((x) => x.id === id);
    Object.assign(host, {
        appendMessage: (m: AparteMessage) => { messages.push({ ...m }); },
        addSiblingOf: (_of: string, m: AparteMessage) => { messages.push({ ...m }); return m.id; },
        updateMessage: (id: string, u: Partial<AparteMessage>) => { const m = byId(id); if (m) Object.assign(m, u); },
        addSegment: (s: AparteSegment) => { const m = messages.at(-1); if (m) m.segments = [...(m.segments ?? []), s]; },
        updateSegment: () => {},
        getMessages: () => messages,
        updateLastMessage: () => {}, typeName: () => {}, setUsage: () => {},
    });
    return { host, messages };
}

const cleanups: (() => void)[] = [];
afterEach(() => {
    while (cleanups.length) cleanups.pop()!();
    document.body.innerHTML = '';
    aparteGlobalConfig.reset();
    vi.restoreAllMocks();
});

function openChat() {
    const { host, messages } = chatHost();
    const seen: AparteStreamRunOptions[] = [];
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    aparteGlobalConfig.setModelConfig({ defaultProvider: 'openai', defaultModel: 'gpt-a' });
    const client = new AparteClient({
        autoRegister: false,
        streamRunner: async (opts: AparteStreamRunOptions) => {
            seen.push(opts);
            opts.emitter({ type: 'run-start' });
            opts.emitter({ type: 'turn-start' });
            opts.emitter({ type: 'text-delta', delta: 'ok' });
            opts.emitter({ type: 'text-flush' });
            opts.emitter({ type: 'run-done' });
            return undefined;
        },
    } as never);
    client.start();
    cleanups.push(() => client.stop());
    const dispatch = (type: string, detail: Record<string, unknown>) => host.dispatchEvent(
        new CustomEvent(type, { detail: { targetId: 'host', ...detail }, bubbles: true, composed: true }),
    );
    const settled = () => vi.waitFor(() => expect(messages.some((m) => m.role === 'assistant' && (m.status === 'pending' || m.status === 'streaming'))).toBe(false));
    /** Sends a question, then retries its reply with `detail`; returns the run and the new reply. */
    const retry = async (detail: Record<string, unknown>) => {
        dispatch('aparte-send', { content: 'hello', timestamp: Date.now() });
        await vi.waitFor(() => expect(seen).toHaveLength(1));
        await settled();
        const reply = messages.find((m) => m.role === 'assistant')!;
        dispatch('aparte-retry', { messageId: reply.id, ...detail });
        await vi.waitFor(() => expect(seen).toHaveLength(2));
        await settled();
        return { run: seen[1]!, sibling: messages.filter((m) => m.role === 'assistant').at(-1)! };
    };
    return { retry };
}

describe('a retry that names a model', () => {
    it('runs on that model and provider, and the new reply records them', async () => {
        const { retry } = openChat();
        const { run, sibling } = await retry({ providerId: 'anthropic', modelId: 'claude-b' });
        expect(run.baseRequest.modelId).toBe('claude-b');
        expect(sibling.model).toEqual(expect.objectContaining({ providerId: 'anthropic', modelId: 'claude-b' }));
    });

    it('takes the chat\'s provider when it names only a model', async () => {
        const { retry } = openChat();
        const { sibling } = await retry({ modelId: 'gpt-b' });
        expect(sibling.model).toEqual(expect.objectContaining({ providerId: 'openai', modelId: 'gpt-b' }));
    });

    it('runs on the chat\'s model when it names none, as before', async () => {
        const { retry } = openChat();
        const { run, sibling } = await retry({});
        expect(run.baseRequest.modelId).toBe('gpt-a');
        expect(sibling.model).toEqual(expect.objectContaining({ providerId: 'openai', modelId: 'gpt-a' }));
    });

    it('says on the new reply that a provider it names is not in the page, rather than leave it waiting', async () => {
        const { host, messages } = chatHost();
        vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        aparteGlobalConfig.registerAIProvider({
            id: 'openai', getMetadata: () => ({ id: 'openai', name: 'OpenAI' }),
            getModels: () => [{ id: 'gpt-a', name: 'A' }], chat: async () => '',
        } as never);
        aparteGlobalConfig.setModelConfig({ defaultProvider: 'openai', defaultModel: 'gpt-a' });
        messages.push(
            { id: 'u1', role: 'user', content: 'hello', timestamp: 1 },
            { id: 'a1', role: 'assistant', content: 'hi', timestamp: 2, status: 'completed' },
        );
        const client = new AparteClient({ autoRegister: false } as never);
        client.start();
        cleanups.push(() => client.stop());
        host.dispatchEvent(new CustomEvent('aparte-retry', {
            detail: { targetId: 'host', messageId: 'a1', providerId: 'nowhere', modelId: 'x' }, bubbles: true, composed: true,
        }));
        await vi.waitFor(() => expect(messages).toHaveLength(3));
        const sibling = messages[2]!;
        await vi.waitFor(() => expect(sibling.segments?.some((s) => s.type === 'error')).toBe(true));
    });

    it('leaves the chat\'s model as it was for the next send', async () => {
        const { retry } = openChat();
        await retry({ providerId: 'anthropic', modelId: 'claude-b' });
        expect(aparteGlobalConfig.getModelConfig()).toEqual(expect.objectContaining({ defaultProvider: 'openai', defaultModel: 'gpt-a' }));
    });
});
