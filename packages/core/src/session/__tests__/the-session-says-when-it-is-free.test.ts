/**
 * The last news a reader gets after a reply finds the chat free: a Retry button drawn from
 * `can()` in that call is there. Told a moment too early, it read a busy chat and heard no more.
 *
 * @vitest-environment node
 */
import { describe, expect, it, vi } from 'vitest';
import { AparteLogicConfig } from '../../config/logic-config.js';
import { createChatSession } from '../create-chat-session.js';

type Reply = (out: ReadableStreamDefaultController) => void;
const endings: Record<string, Reply> = {
    'a reply that ends': (out) => { out.enqueue({ type: 'text', delta: 'hello' }); out.enqueue({ type: 'done' }); out.close(); },
    'a reply that fails': (out) => { out.enqueue({ type: 'text', delta: 'hel' }); out.error(new Error('the network went')); },
    'a reply that is stopped': (out) => { out.enqueue({ type: 'text', delta: 'hel' }); },
};

describe('the last news of a reply', () => {
    it.each(Object.keys(endings))('%s: the chat is free by then', async (name) => {
        vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        const config = new AparteLogicConfig();
        config.registerAIProvider({ id: 'p', getMetadata: () => ({ id: 'p', name: 'P' }), getModels: () => [{ id: 'm', name: 'M' }], chat: async () => '' } as never);
        config.setModelConfig({ defaultProvider: 'p', defaultModel: 'm' });
        config.setTransport({ chat: async () => new ReadableStream({ start: endings[name]! }) } as never);
        const session = createChatSession({ config });
        const seen: { status: string; retry: boolean }[] = [];
        session.subscribe(() => {
            const last = session.getMessages().at(-1);
            seen.push({ status: session.getSnapshot().status, retry: last?.role === 'assistant' && session.can(last.id).retry });
        });
        const turn = session.send('hi');
        if (name === 'a reply that is stopped') {
            await vi.waitFor(() => expect(session.getMessages().at(-1)?.segments?.length).toBeGreaterThan(0));
            session.stop();
        }
        await turn;
        await new Promise((r) => { setTimeout(r, 5); });
        expect(seen[0]!.status).toBe('running');
        expect(seen.at(-1)).toEqual({ status: 'idle', retry: true });
    });
});
