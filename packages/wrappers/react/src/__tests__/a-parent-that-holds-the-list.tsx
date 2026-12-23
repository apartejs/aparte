/** A chat whose messages live in its parent's state, in StrictMode, and replies the test writes. */
import { StrictMode, useState } from 'react';
import { act, render } from '@testing-library/react';
import { expect, vi } from 'vitest';
import { AparteClient, AparteConfig } from '@aparte/core';
import type { AparteMessage } from '@aparte/core';
import { AparteChat } from '../components/AparteChat';

export const said = (m: AparteMessage): string =>
    (m.segments ?? []).map((s) => (s as { content?: string }).content ?? '').join('') || (m.content ?? '');

export function parentHoldsTheList() {
    const config = new AparteConfig();
    config.registerAIProvider({ id: 'p', getMetadata: () => ({ id: 'p', name: 'P' }), getModels: () => [{ id: 'm', name: 'M' }], chat: async () => '' } as never);
    config.setModelConfig({ defaultProvider: 'p', defaultModel: 'm' });
    const replies: { say(text: string): void; end(): void }[] = [];
    const requests: string[][] = [];
    config.setTransport({
        chat: async (_provider: unknown, request: { messages: { content: unknown }[] }) => {
            requests.push(request.messages.map((m) => (typeof m.content === 'string' ? m.content : JSON.stringify(m.content))));
            return new ReadableStream({
                start(c) { replies.push({ say: (delta) => c.enqueue({ type: 'text', delta }), end: () => { c.enqueue({ type: 'done' }); c.close(); } }); },
            });
        },
    } as never);
    const client = new AparteClient({ config });
    client.start();

    const parent = {} as { messages: AparteMessage[]; set: (change: (messages: AparteMessage[]) => AparteMessage[]) => void };
    function Parent() {
        const [messages, setMessages] = useState<AparteMessage[]>([]);
        parent.messages = messages;
        parent.set = setMessages;
        return <AparteChat config={config} messages={messages} onMessagesChange={setMessages} />;
    }
    const ui = render(<StrictMode><Parent /></StrictMode>);
    const root = ui.container.querySelector('[data-aparte-chat]')!;
    const fire = (type: string, detail: Record<string, unknown>) =>
        root.querySelector('aparte-composer')!.dispatchEvent(new CustomEvent(type, { bubbles: true, composed: true, detail: { targetId: root.id, ...detail } }));
    const bubbles = () => [...root.querySelectorAll('aparte-chat-bubble')];

    /** Send, and wait for the model to be asked. */
    const ask = async (question: string) => {
        const before = replies.length;
        fire('aparte-send', { content: question });
        await vi.waitFor(() => expect(replies).toHaveLength(before + 1));
        return replies.at(-1)!;
    };
    /** Finish the reply being written, and wait for the parent to hold it whole. */
    const answer = async (reply: { say(text: string): void; end(): void }, text: string) => {
        reply.say(text);
        reply.end();
        await vi.waitFor(() => {
            expect(parent.messages.at(-1)?.status).toBe('completed');
            expect(said(parent.messages.at(-1)!)).toContain(text);
        });
    };
    return {
        parent, requests, replies, ask, answer,
        exchange: async (question: string, reply: string) => answer(await ask(question), reply),
        retry: async (reply: string) => {
            const before = replies.length;
            fire('aparte-retry', { messageId: bubbles().at(-1)!.getAttribute('message-id') });
            await vi.waitFor(() => expect(replies).toHaveLength(before + 1));
            await answer(replies.at(-1)!, reply);
        },
        /** The parent writes its own list. */
        write: (change: (messages: AparteMessage[]) => AparteMessage[]) => act(async () => { parent.set(change); }),
        held: () => parent.messages.map(said),
        /** What each bubble says, as a person reads it. */
        shown: () => bubbles().map((b) => {
            const body = b.querySelector('.aparte-message-content')?.cloneNode(true) as Element | undefined;
            for (const el of body?.querySelectorAll('[class*=typing],[class*=waiting]') ?? []) el.remove();
            return body?.textContent?.trim() ?? '';
        }),
        picker: () => bubbles().at(-1)?.querySelector('.aparte-branch-picker')?.textContent?.match(/\d+\s*\/\s*\d+/)?.[0].replace(/\s/g, ''),
        stop: () => client.stop(),
    };
}
