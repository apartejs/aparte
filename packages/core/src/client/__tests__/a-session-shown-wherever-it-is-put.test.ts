/** @vitest-environment jsdom */
/** The chat a session is given to, however the app names it, and what it finds there. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AparteClient } from '../aparte-client.js';
import { attachSession } from '../attach-session.js';
import { sessionOf } from '../session-of.js';
import { aparteGlobalConfig } from '../../config/aparte-config.js';
import { AparteLogicConfig } from '../../config/logic-config.js';
import { attachConfig } from '../../config/config-context.js';
import { createChatSession } from '../../session/create-chat-session.js';
import type { AparteChatRequest } from '../../types/chat.js';
import { settle } from '../../conversations/__tests__/saved-pages.js';
import { chatPage, closePages, configFor, said, type Reply } from './chat-page.js';

type Field = HTMLElement & { value: string; setValue(value: string): void; submit(): void; queue(): void };
const undo: (() => void)[] = [];
afterEach(() => { for (const u of undo.splice(0).reverse()) u(); closePages(); vi.restoreAllMocks(); });
function app() {
    const requests: AparteChatRequest[] = [], replies: Reply[] = [];
    return { config: configFor(requests, replies), requests, replies };
}

describe('attachSession', () => {
    it('given a panel the chat is in, finds it, and a chat with no id gets one its composer answers to', async () => {
        const { config, replies } = app();
        const panel = document.createElement('section');
        panel.innerHTML = '<h2>Help</h2><aparte-chat></aparte-chat>';
        document.body.append(panel);
        await settle();
        const session = createChatSession({ config });
        undo.push(attachSession(panel, session));
        const chat = panel.querySelector('aparte-chat')!;
        expect(chat.id).toMatch(/^aparte-session-/);
        expect(sessionOf(chat)).toBe(session);
        const field = chat.querySelector<Field>('aparte-composer')!;
        field.setValue('hi');
        field.submit();
        await vi.waitFor(() => expect(replies).toHaveLength(1));
    });

    it('given a transcript with no composer, draws in it, and sends what waits itself', async () => {
        const { config, replies } = app();
        const chat = document.createElement('div');
        chat.setAttribute('data-aparte-chat', '');
        chat.append(document.createElement('aparte-chat-viewport'));
        document.body.append(chat);
        await settle();
        const session = createChatSession({ config });
        undo.push(attachSession(chat, session));
        void session.send('one');
        await vi.waitFor(() => expect(replies).toHaveLength(1));
        expect(await session.send('two')).toMatchObject({ outcome: 'queued' });
        replies[0]!.say('A');
        replies[0]!.end();
        await vi.waitFor(() => expect(replies).toHaveLength(2));
        expect(said(session.getMessages())).toEqual(['one', 'A', 'two', '']);
        expect(chat.querySelectorAll('aparte-chat-bubble')).toHaveLength(4);
    });

    it('what waited when the person stopped the reply is back in the field, not lost', async () => {
        const { config, replies } = app();
        config.setQueueWhileStreaming(true);
        const page = await chatPage({ kept: false, client: false });
        const session = createChatSession({ config });
        void session.send('one');
        await vi.waitFor(() => expect(replies).toHaveLength(1));
        void session.send('and this');
        await settle();
        session.stop();
        await settle();
        undo.push(attachSession(page.chat, session));
        expect(page.chat.querySelector<Field>('aparte-composer')!.value).toBe('and this');
        expect(session.getSnapshot().queue).toEqual([]);
    });

    it('a session with the logic’s config alone, in a page that set none: the page’s words, and Retry and Continue answered', async () => {
        const config = new AparteLogicConfig();
        let asked = 0;
        config.registerAIProvider({ id: 'p', getMetadata: () => ({ id: 'p', name: 'P' }), getModels: () => [{ id: 'm', name: 'M' }], chat: async () => '', continueRequest: (r: unknown) => r } as never);
        config.setModelConfig({ defaultProvider: 'p', defaultModel: 'm' });
        config.setTransport({ chat: async () => new ReadableStream({ start(c) { c.enqueue({ type: 'text', delta: `r${++asked}` }); c.enqueue({ type: 'done', finishReason: 'length' }); c.close(); } }) } as never);
        const chat = document.createElement('aparte-chat');
        chat.id = 'bare';
        document.body.append(chat);
        await settle();
        const session = createChatSession({ config });
        undo.push(attachSession(chat, session));
        await session.send('hi');
        const reply = session.getMessages().at(-1)!;
        const tell = (type: string, detail: object): boolean => chat.dispatchEvent(new CustomEvent(type, { bubbles: true, composed: true, detail }));
        tell('aparte-continue', { messageId: reply.id, targetId: 'bare' });
        await vi.waitFor(() => expect(asked).toBe(2));
        await settle(20);
        tell('aparte-retry', { messageId: reply.id, modelId: 'm', providerId: 'p' });
        await vi.waitFor(() => expect(asked).toBe(3));
    });
});

it('sessionOf, for a chat with no id whose client is kept to another: says to give it one', async () => {
    const { config } = app();
    const client = new AparteClient({ config, scopeToTargetId: 'other' });
    client.start();
    undo.push(() => client.stop());
    const chat = document.createElement('aparte-chat');
    document.body.append(chat);
    attachConfig(chat, config);
    await settle();
    const warned = vi.spyOn(console, 'warn').mockImplementation(() => { /* read below */ });
    expect(sessionOf(chat)).toBeNull();
    expect(warned.mock.calls.flat().join(' ')).toContain('the id you give the chat');
    expect(aparteGlobalConfig).toBeDefined();
});
