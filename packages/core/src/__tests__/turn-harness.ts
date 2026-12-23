/**
 * A turn, driven the way an app drives it: a real transcript, a real client, a model the test
 * answers for, and events. What a test asserts is what a person or an app can see: the messages,
 * the requests that left, how the turn ended.
 *
 * Imported by its relative path from the packages beside core too, as `element-contract.ts` is.
 */
import { vi } from 'vitest';
import { AparteClient, type AparteClientOptions } from '../client/aparte-client.js';
import type { AparteChatViewport } from '../components/viewport/aparte-chat-viewport.js';
import { AparteConfig } from '../config/aparte-config.js';
import type { AparteChatRequest, AparteStreamEvent } from '../types/chat.js';
import type { AparteMessage } from '../types/models.js';

export type TurnEnd = 'done' | 'error' | 'aborted';
type Answer = AparteStreamEvent[] | ReadableStream<AparteStreamEvent>;

export interface TurnHarnessOptions extends Omit<AparteClientOptions, 'config'> {
    /** Default: a new config with a provider `mock` and its model `m`. */
    config?: AparteConfig;
    /** The element written into. Default: a real `<aparte-chat-viewport>` added to the page. */
    target?: HTMLElement;
    /** The transcript before the first turn. */
    seed?: AparteMessage[];
    /** What the model answers, call by call. Default: `ok`. */
    answer?(request: AparteChatRequest, call: number, signal?: AbortSignal): Answer | Promise<Answer>;
}

export interface TurnHarness {
    readonly client: AparteClient;
    readonly config: AparteConfig;
    readonly chat: HTMLElement;
    /** What the transport was handed, in order. */
    readonly requests: AparteChatRequest[];
    messages(): AparteMessage[];
    /** Dispatch an event of this chat, and wait for nothing. */
    fire(type: string, detail?: Record<string, unknown>): void;
    /** `fire`, then how the turn it started ended. No end in 5 s is an error that names the event. */
    turn(type: string, detail?: Record<string, unknown>): Promise<TurnEnd>;
    send(content: string, detail?: Record<string, unknown>): Promise<TurnEnd>;
    dispose(): void;
}

let harnesses = 0;

export function turnHarness(options: TurnHarnessOptions = {}): TurnHarness {
    const { config = new AparteConfig(), target, seed, answer = () => [{ type: 'text', delta: 'ok' }, { type: 'done' }], ...client } = options;
    if (!config.getModelConfig().defaultProvider) {
        config.registerAIProvider({ id: 'mock', getMetadata: () => ({ id: 'mock', name: 'Mock' }), getModels: () => [{ id: 'm', name: 'M' }], chat: async () => '' } as never);
        config.setModelConfig({ defaultProvider: 'mock', defaultModel: 'm' });
    }
    const requests: AparteChatRequest[] = [];
    config.setTransport({
        chat: async (_provider, request, _auth, context) => {
            requests.push(request);
            const said = await answer(request, requests.length - 1, context?.signal);
            if (!Array.isArray(said)) return said;
            return new ReadableStream<AparteStreamEvent>({ start(out) { for (const event of said) out.enqueue(event); out.close(); } });
        },
    });

    const chat = target ?? document.createElement('aparte-chat-viewport');
    chat.id ||= `turn-harness-${++harnesses}`;
    const placed = !chat.isConnected;
    if (placed) document.body.append(chat);
    if (seed) (chat as AparteChatViewport).setMessages(seed);
    const running = new AparteClient({ autoRegister: false, targetResolver: () => chat, ...client, config });
    running.start();

    const fire = (type: string, detail: Record<string, unknown> = {}): void => {
        chat.dispatchEvent(new CustomEvent(type, { bubbles: true, composed: true, detail: { targetId: chat.id, timestamp: 1, ...detail } }));
    };
    const turn = async (type: string, detail?: Record<string, unknown>): Promise<TurnEnd> => {
        const ended: TurnEnd[] = [];
        const listening = new AbortController();
        for (const end of ['done', 'error', 'aborted'] as const) {
            chat.addEventListener(`aparte-message-${end}`, () => ended.push(end), { signal: listening.signal });
        }
        try {
            fire(type, detail);
            await vi.waitFor(() => { if (!ended.length) throw new Error(`${type}: the turn did not end`); }, { timeout: 5000, interval: 1 });
            // What the turn writes on its way out, after it said it ended.
            await new Promise((resolve) => { setTimeout(resolve, 0); });
            return ended[0]!;
        } finally {
            listening.abort();
        }
    };
    return {
        client: running, config, chat, requests, fire, turn,
        messages: () => (chat as AparteChatViewport).getMessages(),
        send: (content, detail) => turn('aparte-send', { content, ...detail }),
        dispose() { running.stop(); if (placed) chat.remove(); },
    };
}
