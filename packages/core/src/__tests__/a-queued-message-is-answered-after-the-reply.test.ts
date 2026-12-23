// @vitest-environment jsdom
/**
 * End to end with a client: a message queued while a reply streams is answered once that
 * reply ends. The composer's own test proves the queue; this one proves the client takes the
 * queued send as a turn of its own, after closing the one it waited for, and asks the model
 * with it as the last thing the person said.
 */
import { describe, it, expect, afterEach, vi } from 'vitest';
import type { AparteComposer } from '../components/composer/aparte-composer.js';
import type { AparteChatViewport } from '../components/viewport/aparte-chat-viewport.js';
import { AparteClient } from '../client/aparte-client.js';
import { AparteConfig } from '../config/index.js';
import type { AparteChatRequest } from '../types/index.js';

describe('a message queued during a reply', () => {
    const started: AparteClient[] = [];
    afterEach(() => {
        for (const client of started.splice(0)) client.stop();
        document.body.innerHTML = '';
    });

    it('goes to the model once the reply ends, as the last thing the person said', async () => {
        document.body.innerHTML = '<aparte-chat id="chat-q"></aparte-chat>';
        const viewport = document.querySelector('aparte-chat-viewport') as AparteChatViewport;
        const composer = document.querySelector('aparte-composer') as AparteComposer;
        await vi.waitFor(() => expect(typeof composer.streaming).toBe('boolean'));

        // The first reply stays open until the test lets it end.
        let endFirst!: () => void;
        const requests: AparteChatRequest[] = [];
        const cfg = new AparteConfig();
        cfg.registerAIProvider({ id: 'mock', getMetadata: () => ({ id: 'mock', name: 'M' }), getModels: () => [{ id: 'm', name: 'M' }] } as never);
        cfg.setKeyProvider(() => 'k');
        cfg.setModelConfig({ defaultProvider: 'mock', defaultModel: 'm' });
        cfg.setTransport({
            chat: (_provider: unknown, request: AparteChatRequest) => {
                requests.push(request);
                const first = requests.length === 1;
                return new ReadableStream({
                    async start(controller) {
                        if (first) {
                            controller.enqueue({ type: 'text', delta: 'an answer' });
                            await new Promise<void>((resolve) => { endFirst = resolve; });
                        }
                        controller.enqueue({ type: 'done' });
                        controller.close();
                    },
                });
            },
        } as never);
        const client = new AparteClient({ config: cfg, autoRegister: false });
        client.start();
        started.push(client);

        composer.setValue('first question');
        composer.submit();
        await vi.waitFor(() => expect(composer.streaming).toBe(true));

        composer.setValue('and a follow-up');
        composer.queue();
        expect(requests).toHaveLength(1);

        endFirst();
        await vi.waitFor(() => expect(requests).toHaveLength(2));
        const users = requests[1]!.messages.filter((m) => m.role === 'user').map((m) => m.content);
        expect(users.at(-1)).toBe('and a follow-up');
        expect(viewport.getMessages().filter((m) => m.role === 'user').map((m) => m.content)).toEqual(['first question', 'and a follow-up']);
        await vi.waitFor(() => expect(composer.streaming).toBe(false));
        expect(composer.queued).toEqual([]);
    });
});
