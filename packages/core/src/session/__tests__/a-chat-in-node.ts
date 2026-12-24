/** A session in Node, with a scripted model. */
import { AparteLogicConfig } from '../../config/logic-config.js';
import type { AparteChatRequest, AparteStreamEvent } from '../../types/chat.js';
import type { AparteMessage } from '../../types/models.js';
import type { AparteChatSession, AparteSessionOptions } from '../../types/session.js';
import { createChatSession } from '../create-chat-session.js';

export type Turn = AparteStreamEvent[] | (() => ReadableStream);
export const says = (delta: string): AparteStreamEvent => ({ type: 'text', delta }) as AparteStreamEvent;
export const settle = (ms = 5): Promise<void> => new Promise((r) => { setTimeout(r, ms); });

/** A reply the test writes. */
export function open() {
    let out!: ReadableStreamDefaultController;
    const reply = {
        cut: false,
        turn: () => new ReadableStream({ start(c) { out = c; }, cancel() { reply.cut = true; } }),
        put: (event: AparteStreamEvent) => out.enqueue(event),
        say: (text: string) => out.enqueue(says(text)),
        end: () => { out.enqueue({ type: 'done' }); out.close(); },
        fail: (error: Error) => out.error(error),
    };
    return reply;
}
export function chat(turns: Turn[], options: Partial<AparteSessionOptions> = {}, config = new AparteLogicConfig()) {
    config.registerAIProvider({
        id: 'p', getMetadata: () => ({ id: 'p', name: 'P' }), getModels: () => [{ id: 'm', name: 'M' }], chat: async () => '',
        continueRequest: (request: AparteChatRequest, partial: string) => ({ ...request, messages: [...request.messages, { role: 'assistant', content: partial }] }),
    } as never);
    config.setModelConfig({ defaultProvider: 'p', defaultModel: 'm' });
    const requests: AparteChatRequest[] = [];
    config.setTransport({
        chat: async (_provider: unknown, request: AparteChatRequest) => {
            requests.push(request);
            const turn = turns[requests.length - 1] ?? [];
            if (typeof turn === 'function') return turn();
            return new ReadableStream({ start(c) { for (const event of [...turn, { type: 'done' }]) c.enqueue(event); c.close(); } });
        },
    } as never);
    return { session: createChatSession({ config, ...options }), requests, config };
}
export const words = (m: AparteMessage | undefined): string => (m?.segments ?? []).map((s) => (s as { content?: string }).content ?? '').join('');
export const texts = (s: AparteChatSession): unknown[] => s.getMessages().map((m) => (m.role === 'user' ? m.content : words(m)));
