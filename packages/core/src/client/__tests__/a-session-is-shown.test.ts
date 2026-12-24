/**
 * An app makes a session, and shows it in a chat of its page.
 *
 * @vitest-environment jsdom
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import '../../index.js';
import { AparteClient } from '../aparte-client.js';
import { attachSession } from '../attach-session.js';
import { sessionOf } from '../session-of.js';
import type { AparteChat } from '../../components/chat/aparte-chat.js';
import type { AparteChatViewport } from '../../components/viewport/aparte-chat-viewport.js';
import { aparteGlobalConfig, type AparteConfig } from '../../config/aparte-config.js';
import { AparteLogicConfig } from '../../config/logic-config.js';
import { resolveConfig } from '../../config/config-context.js';
import { AparteConversationManager } from '../../conversations/conversation-manager.js';
import { linkConversation } from '../../conversations/link-conversation.js';
import { Disk, open, settle, configOf } from '../../conversations/__tests__/saved-pages.js';
import { AparteChatHost } from '../../host/aparte-chat-host.js';
import { createChatSession } from '../../session/create-chat-session.js';
import type { AparteMessage } from '../../types/index.js';
import { chatPage, closePages, configFor, said, type Reply } from './chat-page.js';

const undo: (() => void)[] = [];
afterEach(() => { for (const u of undo.splice(0).reverse()) u(); closePages(); vi.restoreAllMocks(); });

function chat(id = 'a'): AparteChat & { viewport: AparteChatViewport } {
    const el = document.createElement('aparte-chat') as AparteChat & { viewport: AparteChatViewport };
    el.id = id;
    document.body.append(el);
    return el;
}
const shown = (el: { viewport: AparteChatViewport }): unknown[] => said(el.viewport.getMessages());
const field = (el: Element): { value: string; setValue(v: string): void; submit(): void; queue(): void; streaming: boolean } => el.querySelector('aparte-composer') as never;
function app() {
    const requests: never[] = [], replies: Reply[] = [], ran: string[] = [];
    const config = configFor(requests as never, replies, ran);
    return { config, requests, replies, ran, session: () => createChatSession({ config }) };
}
const replyTo = async (replies: Reply[], count: number): Promise<Reply> => { await vi.waitFor(() => expect(replies).toHaveLength(count)); return replies.at(-1)!; };

describe('a session given to a chat', () => {
    it('is drawn, written to from the composer, and nobody else answers: one send, one request', async () => {
        const { config, replies, session: make } = app();
        const client = new AparteClient({ config });
        client.start();
        undo.push(() => client.stop());
        const el = chat();
        await settle();
        const session = make();
        undo.push(attachSession(el, session));
        expect(sessionOf(el)).toBe(session);
        field(el).setValue('hi');
        field(el).submit();
        const reply = await replyTo(replies, 1);
        await vi.waitFor(() => expect(field(el).streaming).toBe(true));
        reply.say('hello');
        reply.end();
        await vi.waitFor(() => expect(shown(el)).toEqual(['hi', 'hello']));
        await vi.waitFor(() => expect(field(el).streaming).toBe(false));
        expect(replies).toHaveLength(1);
        expect(said(session.getMessages())).toEqual(['hi', 'hello']);
        expect(el.querySelectorAll('aparte-chat-bubble')).toHaveLength(2);
    });

    it('two sessions take turns in one chat: each keeps its reply, its question, what waits and what was typed', async () => {
        const { replies, ran, session: make, config } = app();
        config.setQueueWhileStreaming(true);
        const el = chat();
        await settle();
        const [one, two] = [make(), make()];
        attachSession(el, one);
        field(el).setValue('pay');
        field(el).submit();
        const first = await replyTo(replies, 1);
        first.tool('c1');
        first.end();
        await vi.waitFor(() => expect(el.querySelector('[data-aparte-panel]')).toBeTruthy());
        void one.send('and then');
        await vi.waitFor(() => expect(one.getSnapshot().queue).toHaveLength(1));

        const leave = attachSession(el, two);
        undo.push(leave);
        expect(shown(el)).toEqual([]);
        await vi.waitFor(() => expect(el.querySelector('[data-aparte-panel]')).toBeNull());
        expect(field(el).streaming).toBe(false);
        expect(field(el).value).toBe('');
        expect(one.getSnapshot()).toMatchObject({ status: 'waiting', waiting: [{ id: 'c1' }], queue: [{ content: 'and then' }] });
        field(el).setValue('half a thought');

        attachSession(el, one);
        expect(two.draft).toBe('half a thought');
        expect(field(el).value).toBe('');
        expect(field(el).streaming).toBe(true);
        await vi.waitFor(() => expect(el.querySelector('[data-aparte-panel]')).toBeTruthy());
        await one.answer('c1', { action: 'accept' });
        const second = await replyTo(replies, 2);
        second.say('paid');
        second.end();
        await vi.waitFor(() => expect(shown(el).slice(0, 2)).toEqual(['pay', 'paid']));
        expect(ran).toEqual(['c1']);

        undo.push(attachSession(el, two));
        expect(field(el).value).toBe('half a thought');
    });

    it('a reply that ends out of sight is there when the session comes back', async () => {
        const { replies, session: make } = app();
        const el = chat();
        await settle();
        const [one, two] = [make(), make()];
        attachSession(el, one);
        field(el).setValue('hi');
        field(el).submit();
        const reply = await replyTo(replies, 1);
        reply.say('hel');
        await settle();
        attachSession(el, two);
        const heard = vi.fn();
        el.addEventListener('aparte-message-done', heard);
        reply.say('lo');
        reply.end();
        await vi.waitFor(() => expect(one.getSnapshot().status).toBe('idle'));
        expect(heard).not.toHaveBeenCalled();
        expect(shown(el)).toEqual([]);
        undo.push(attachSession(el, one));
        expect(shown(el)).toEqual(['hi', 'hello']);
    });

    it('shows in one chat at a time: given to a second, it leaves the first, and the console says so', async () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        const { session: make } = app();
        const [a, b] = [chat('a'), chat('b')];
        await settle();
        const session = make();
        session.append({ id: 'm', role: 'user', content: 'mine', timestamp: 1 });
        attachSession(a, session);
        expect(shown(a)).toEqual(['mine']);
        undo.push(attachSession(b, session));
        expect(shown(b)).toEqual(['mine']);
        expect(shown(a)).toEqual([]);
        expect(sessionOf(a)).toBeNull();
        // Once the render is over: two chats that change sessions in one are told nothing.
        await settle();
        expect(warn.mock.calls.flat().join(' ')).toContain('one chat at a time');
    });

    it('a logic config leaves the chat the page’s to draw with; a page’s config is put on the chat', async () => {
        const el = chat();
        await settle();
        const bare = createChatSession({ config: new AparteLogicConfig() });
        const leave = attachSession(el, bare);
        expect(resolveConfig(el)).toBe(aparteGlobalConfig);
        leave();
        const { config, session: make } = app();
        const off = attachSession(el, make());
        expect(resolveConfig(el)).toBe(config);
        off();
        expect(resolveConfig(el)).toBe(aparteGlobalConfig);
    });

    it('the function it returns empties the chat, and the client answers it again', async () => {
        const page = await chatPage({ kept: false });
        const session = createChatSession({ config: page.config });
        session.append({ id: 'm', role: 'user', content: 'mine', timestamp: 1 });
        const leave = attachSession(page.chat, session);
        expect(page.shown()).toEqual(['mine']);
        leave();
        expect(page.shown()).toEqual([]);
        const reply = await page.send('hi');
        reply.end();
        await settle();
        expect(page.shown()[0]).toBe('hi');
        expect(said(session.getMessages())).toEqual(['mine']);
    });
});

describe('who makes a session closes it', () => {
    function host(config: AparteConfig, id = 'w') {
        const el = document.createElement('div');
        el.setAttribute('data-aparte-chat', '');
        const viewport = document.createElement('aparte-chat-viewport') as AparteChatViewport;
        (el as unknown as { viewport: unknown }).viewport = viewport;
        el.append(viewport);
        document.body.append(el);
        const state = { list: [] as AparteMessage[] };
        const made = new AparteChatHost({
            hostId: id, host: el, viewport, setMessages: (list: AparteMessage[]) => { state.list = list; },
            getMessages: () => state.list, afterRender: (cb: () => void) => { queueMicrotask(cb); },
        } as never, { config });
        return { el, viewport, state, unbind: made.bind() };
    }
    it('the client’s: a wrapper unmounted in the middle of a reply cuts it, and keeps what had arrived', async () => {
        const { config, replies } = app();
        const disk = new Disk();
        const manager = new AparteConversationManager(disk.adapter() as never);
        await manager.init();
        config.setConversationManager(manager);
        const client = new AparteClient({ config });
        client.start();
        undo.push(() => client.stop());
        const { el, unbind } = host(config);
        el.dispatchEvent(new CustomEvent('aparte-send', { bubbles: true, composed: true, detail: { content: 'hi', targetId: 'w' } }));
        const reply = await replyTo(replies, 1);
        reply.say('half');
        await settle(20);
        unbind();
        el.remove();
        await settle(30);
        expect(reply.cut).toBe(true);
        const [id] = [...disk.rows.keys()];
        expect(disk.said(id!)).toEqual(['hi', 'half']);
        expect(disk.messages(id!)[1]).toMatchObject({ interrupted: 'page' });
    });

    it('the app’s: unmounted, it goes on, and ends', async () => {
        const one = open();
        const disk = new Disk();
        const manager = new AparteConversationManager(disk.adapter() as never);
        await manager.init();
        const session = createChatSession({ config: configOf([one.turn]) });
        const link = linkConversation(session, manager);
        const { el, unbind, state } = host(aparteGlobalConfig);
        attachSession(el, session);
        const turn = session.send('hi');
        await settle();
        one.say('hel');
        await vi.waitFor(() => expect(said(state.list)).toEqual(['hi', 'hel']));
        unbind();
        el.remove();
        one.say('lo');
        one.end();
        await turn;
        await link.save();
        expect(one.cut).toBe(false);
        expect(disk.said(session.getSnapshot().conversationId!)).toEqual(['hi', 'hello']);
        session.dispose();
    });
});
