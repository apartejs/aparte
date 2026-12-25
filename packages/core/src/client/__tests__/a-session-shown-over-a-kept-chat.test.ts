/** @vitest-environment jsdom */
/**
 * A chat that keeps its conversations is given a session of the app's to show, and given back. What it
 * kept is left as for another conversation: nothing of the session reaches it, and nothing of it the session.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AparteClient } from '../aparte-client.js';
import { attachSession } from '../attach-session.js';
import { startedClients } from '../chat-parts.js';
import { sessionOf } from '../session-of.js';
import { AparteChatHost } from '../../host/aparte-chat-host.js';
import { AparteConversationManager } from '../../conversations/conversation-manager.js';
import { linkConversation } from '../../conversations/link-conversation.js';
import { createChatSession } from '../../session/create-chat-session.js';
import { resolveConfig } from '../../config/config-context.js';
import { AparteLogicConfig } from '../../config/logic-config.js';
import type { AparteConfig } from '../../config/aparte-config.js';
import type { AparteChatViewport } from '../../components/viewport/aparte-chat-viewport.js';
import type { AparteChatRequest } from '../../types/chat.js';
import type { AparteMessage } from '../../types/models.js';
import { Disk, settle } from '../../conversations/__tests__/saved-pages.js';
import { chatPage, closePages, configFor, said, type Reply } from './chat-page.js';

type Field = HTMLElement & { value: string; attachments: File[]; setValue(value: string): void; addAttachments(files: File[]): void; submit(): void; queue(): void };
const undo: (() => void)[] = [];
afterEach(() => { for (const u of undo.splice(0).reverse()) u(); closePages(); vi.restoreAllMocks(); });
const answer = async (reply: Reply, text: string): Promise<void> => { reply.say(text); reply.end(); await settle(30); };
const field = (chat: Element): Field => chat.querySelector<Field>('aparte-composer')!;
const tell = (from: Element, type: string, detail: object): boolean => from.dispatchEvent(new CustomEvent(type, { bubbles: true, composed: true, detail }));
const open = async (id: string): Promise<void> => { window.dispatchEvent(new CustomEvent('aparte-conversation-select', { detail: { id } })); await settle(30); };

function app() {
    const requests: AparteChatRequest[] = [], replies: Reply[] = [];
    return { config: configFor(requests, replies), requests, replies };
}
async function bare(id = 'a'): Promise<HTMLElement & { viewport: AparteChatViewport }> {
    const chat = document.createElement('aparte-chat') as HTMLElement & { viewport: AparteChatViewport };
    chat.id = id;
    document.body.append(chat);
    await settle();
    return chat;
}
/** What a framework wrapper is, without the framework: a list it holds, and a host that keeps it. */
function wrapper(config: AparteConfig, id = 'w') {
    const el = document.createElement('div');
    el.setAttribute('data-aparte-chat', '');
    const viewport = document.createElement('aparte-chat-viewport') as AparteChatViewport;
    (el as unknown as { viewport: unknown }).viewport = viewport;
    el.append(viewport);
    document.body.append(el);
    const state = { list: [] as AparteMessage[] };
    const host = new AparteChatHost({
        hostId: id, host: el, viewport, setMessages: (list: AparteMessage[]) => { state.list = list; },
        getMessages: () => state.list, afterRender: (then: () => void) => { queueMicrotask(then); },
    } as never, { config });
    return { el, state, host, unbind: host.bind() };
}
/** A page with a conversation open and answered. */
async function kept() {
    const page = await chatPage();
    await answer(await page.send('one'), 'answer one');
    return { page, open: page.controller.activeId! };
}

describe('the conversation a chat had open, once it shows a session', () => {
    it.each(['the tab is hidden', 'the reply outlasts a save'] as const)('is written no more: %s', async (when) => {
        const { page, open: mine } = await kept();
        Object.assign(page.manager, { saveWhileStreaming: when === 'the tab is hidden' ? 5000 : 20 });
        await page.controller.setConversationId(null);
        await page.controller.setConversationId(mine);
        const told: unknown[] = [];
        const hear = (event: Event): void => { told.push((event as CustomEvent).detail); };
        window.addEventListener('aparte-conversation-status', hear);
        undo.push(() => window.removeEventListener('aparte-conversation-status', hear));
        const session = createChatSession({ config: page.config });
        undo.push(attachSession(page.chat, session));
        void session.send('private');
        await settle(20);
        page.replies.at(-1)!.say('half');
        await settle(20);
        if (when === 'the tab is hidden') window.dispatchEvent(new Event('pagehide'));
        await settle(80);
        expect(page.shown()).toEqual(['private', 'half']);
        expect(page.disk.said(mine)).toEqual(['one', 'answer one']);
        expect(told).toEqual([]);
    });

    it('is deleted, and the session keeps its messages, on screen and in its own conversation', async () => {
        const { page, open: mine } = await kept();
        const session = createChatSession({ config: page.config });
        const link = linkConversation(session, page.manager);
        undo.push(attachSession(page.chat, session));
        const turn = session.send('work');
        await settle(20);
        await answer(page.replies.at(-1)!, 'done');
        await turn;
        await page.manager.delete(mine);
        await settle(20);
        await link.save();
        expect(page.shown()).toEqual(['work', 'done']);
        expect(page.disk.said(session.getSnapshot().conversationId!)).toEqual(['work', 'done']);
    });

    it('was on its way: it never lands in the session', async () => {
        const { page, open: mine } = await kept();
        closePages();
        page.disk.slow = 30;
        const next = await chatPage({ disk: page.disk });
        await settle(80);
        void next.controller.setConversationId(mine);
        await settle(5);
        const session = createChatSession({ config: next.config });
        session.append({ id: 'f', role: 'user', content: 'of the session', timestamp: 1 });
        undo.push(attachSession(next.chat, session));
        await settle(100);
        expect(said(session.getMessages())).toEqual(['of the session']);
        expect(next.shown()).toEqual(['of the session']);
        expect(next.disk.said(mine)).toEqual(['one', 'answer one']);
    });

    it('was being answered: the reply goes on and is saved, and what waited behind it is sent', async () => {
        const { page, open: mine } = await kept();
        page.config.setQueueWhileStreaming(true);
        const reply = await page.send('two');
        reply.say('half');
        await settle(10);
        field(page.chat).setValue('three');
        field(page.chat).queue();
        undo.push(attachSession(page.chat, createChatSession({ config: page.config })));
        await settle(10);
        expect(reply.cut).toBe(false);
        reply.say(' and the rest');
        reply.end();
        await vi.waitFor(() => expect(page.replies).toHaveLength(3));
        await answer(page.replies[2]!, 'answer three');
        expect(page.disk.said(mine)).toEqual(['one', 'answer one', 'two', 'half and the rest', 'three', 'answer three']);
    });

    it.each(['none', 'another'] as const)('was being answered, and the session has a config of its own, with %s manager: saved where it was, and the chat has its config back', async (manager) => {
        const { page, open: mine } = await kept();
        const reply = await page.send('two');
        reply.say('half');
        await settle(10);
        const { config } = app(), elsewhere = new Disk();
        if (manager === 'another') {
            const theirs = new AparteConversationManager(elsewhere.adapter() as never);
            await theirs.init();
            config.setConversationManager(theirs);
        }
        const leave = attachSession(page.chat, createChatSession({ config }));
        expect(resolveConfig(page.chat)).toBe(config);
        await settle(10);
        reply.say(' and the rest');
        reply.end();
        await vi.waitFor(() => expect(page.disk.said(mine)).toEqual(['one', 'answer one', 'two', 'half and the rest']));
        expect(elsewhere.rows.size).toBe(0);
        leave();
        expect(resolveConfig(page.chat)).toBe(page.config);
        await open(mine);
        expect(page.shown()).toEqual(['one', 'answer one', 'two', 'half and the rest']);
    });

    it('was being answered in a chat that keeps nothing: the reply is cut, for nobody could come back to it', async () => {
        const page = await chatPage({ kept: false });
        const reply = await page.send('one');
        reply.say('half');
        await settle(10);
        undo.push(attachSession(page.chat, createChatSession({ config: page.config })));
        await settle(10);
        expect(reply.cut).toBe(true);
    });
});

describe('a chat given back', () => {
    it('starts empty: what is sent next is a conversation of its own, saved whole', async () => {
        const { page, open: mine } = await kept();
        attachSession(page.chat, createChatSession({ config: page.config }))();
        expect(page.shown()).toEqual([]);
        await answer(await page.send('new subject'), 'answer new');
        expect(page.requests.at(-1)!.messages.map((m) => m.content)).toEqual(['new subject']);
        expect(page.disk.said(mine)).toEqual(['one', 'answer one']);
        expect(page.controller.activeId).not.toBe(mine);
        expect(page.disk.said(page.controller.activeId!)).toEqual(['new subject', 'answer new']);
    });

    it('opens its conversation again, and saves what comes', async () => {
        const { page, open: mine } = await kept();
        attachSession(page.chat, createChatSession({ config: page.config }))();
        await open(mine);
        await answer(await page.send('two'), 'answer two');
        expect(page.disk.said(mine)).toEqual(['one', 'answer one', 'two', 'answer two']);
    });

    it('saves what code sends', async () => {
        const page = await chatPage();
        attachSession(page.chat, createChatSession({ config: page.config }))();
        void sessionOf(page.chat)!.send('by code');
        await settle(20);
        await answer(page.replies.at(-1)!, 'answer');
        expect([...page.disk.rows.keys()].map((id) => page.disk.said(id))).toEqual([['by code', 'answer']]);
    });
});

describe('a session kept after its conversation was left', () => {
    it('refuses to act, says so, and asks the model nothing', async () => {
        const { page } = await kept();
        const left = sessionOf(page.chat)!;
        await page.controller.setConversationId(null);
        const warned = vi.spyOn(console, 'warn').mockImplementation(() => { /* read below */ });
        expect(await left.send('into nothing')).toEqual({ outcome: 'refused', messageId: null });
        expect(page.requests).toHaveLength(1);
        expect(warned.mock.calls.flat().join(' ')).toContain('sessionOf(chat)');
        expect(sessionOf(page.chat)).not.toBe(left);
    });

    it('still names the conversation whose messages it holds', async () => {
        const { page, open: mine } = await kept();
        const left = sessionOf(page.chat)!;
        await page.controller.setConversationId(null);
        await answer(await page.send('two'), 'answer two');
        expect(left.getSnapshot().conversationId).toBe(mine);
        expect(sessionOf(page.chat)!.getSnapshot().conversationId).toBe(page.controller.activeId);
    });
});

describe('who answers a chat that shows a session', () => {
    it('one that left the page without being detached answers for its id no more', async () => {
        const mine = app(), page = app();
        const client = new AparteClient({ config: page.config });
        client.start();
        undo.push(() => client.stop());
        const first = wrapper(page.config, 'support');
        const session = createChatSession({ config: mine.config });
        attachSession(first.el, session);
        first.unbind();
        first.el.remove();
        const second = wrapper(page.config, 'support');
        undo.push(second.unbind);
        tell(second.el, 'aparte-send', { content: 'for the new chat', targetId: 'support' });
        await settle(30);
        expect([page.requests.length, mine.requests.length]).toEqual([1, 0]);
        expect(session.getMessages()).toEqual([]);
        // And it can be shown again, with nothing to warn about.
        const warned = vi.spyOn(console, 'warn').mockImplementation(() => { /* read below */ });
        undo.push(attachSession(second.el, session));
        expect(warned).not.toHaveBeenCalled();
    });

    it('is said to the other clients of the page, a widget on a 1.x too', async () => {
        const chat = await bare();
        const leave = attachSession(chat, createChatSession({ config: new AparteLogicConfig() }));
        expect([...startedClients()].filter((c) => c.page && c.scope === 'a')).toHaveLength(1);
        leave();
        expect([...startedClients()]).toHaveLength(0);
    });

    it('a stop that came up through another chat stops nothing here; one that names nothing does', async () => {
        const { config, replies } = app();
        const [a, b] = [await bare('a'), await bare('b')];
        const session = createChatSession({ config });
        undo.push(attachSession(a, session));
        void session.send('hi');
        await settle(20);
        tell(b, 'aparte-abort', {});
        await settle(10);
        expect(replies[0]!.cut).toBe(false);
        window.dispatchEvent(new CustomEvent('aparte-abort', { detail: {} }));
        await settle(10);
        expect(replies[0]!.cut).toBe(true);
    });

    it('a session ended while it was shown leaves the chat to its client', async () => {
        const page = await chatPage({ kept: false });
        const session = createChatSession({ config: page.config });
        attachSession(page.chat, session);
        session.dispose();
        field(page.chat).setValue('typed');
        field(page.chat).submit();
        await vi.waitFor(() => expect(page.replies).toHaveLength(1));
        expect(page.shown()[0]).toBe('typed');
    });

    it.each(['queue', 'replace', 'refuse'] as const)('what waits is sent once, in its order, when the turn is slow to start (whenBusy: %s)', async (whenBusy) => {
        const { config, requests, replies } = app();
        config.setQueueWhileStreaming(true);
        const chat = await bare();
        const session = createChatSession({ config, whenBusy, keyResolver: async () => { await settle(10); return 'k'; } } as never);
        undo.push(attachSession(chat, session));
        field(chat).setValue('m0');
        field(chat).submit();
        await vi.waitFor(() => expect(replies).toHaveLength(1));
        for (const text of ['m1', 'm2', 'm3']) { field(chat).setValue(text); field(chat).queue(); }
        for (let n = 1; n <= 4; n++) {
            await vi.waitFor(() => expect(replies).toHaveLength(n));
            await answer(replies[n - 1]!, 'ok');
        }
        expect(requests.map((r) => r.messages.at(-1)!.content)).toEqual(['m0', 'm1', 'm2', 'm3']);
        expect(said(session.getMessages())).toEqual(['m0', 'ok', 'm1', 'ok', 'm2', 'ok', 'm3', 'ok']);
        expect(replies.some((r) => r.cut)).toBe(false);
    });

    it('an edit in the middle of a reply takes the turn over, as in a chat of the client’s', async () => {
        const { config, replies } = app();
        const chat = await bare();
        const session = createChatSession({ config });
        undo.push(attachSession(chat, session));
        void session.send('one');
        await settle(20);
        await answer(replies[0]!, 'a1');
        void session.send('two');
        await settle(20);
        tell(chat, 'aparte-edit', { messageId: session.getMessages()[0]!.id, content: 'ONE', targetId: 'a' });
        await vi.waitFor(() => expect(replies).toHaveLength(3));
        expect(replies[1]!.cut).toBe(true);
        expect(said(session.getMessages())[0]).toBe('ONE');
    });
});

describe('what a session given to a chat brings and takes', () => {
    it('its files go with its draft, and come back with it', async () => {
        const { config } = app();
        const chat = await bare();
        const [one, two] = [createChatSession({ config }), createChatSession({ config })];
        attachSession(chat, one);
        field(chat).setValue('look');
        field(chat).addAttachments([new File(['x'], 'secret.txt')]);
        attachSession(chat, two);
        expect([field(chat).value, field(chat).attachments.length]).toEqual(['', 0]);
        undo.push(attachSession(chat, one));
        expect([field(chat).value, field(chat).attachments.map((f) => f.name)]).toEqual(['look', ['secret.txt']]);
    });

    it('a framework’s list is the session’s, an empty one too, and is emptied when it goes', async () => {
        const { config, replies } = app();
        const client = new AparteClient({ config });
        client.start();
        undo.push(() => client.stop());
        const w = wrapper(config);
        undo.push(w.unbind);
        tell(w.el, 'aparte-send', { content: 'mine', targetId: 'w' });
        await settle(20);
        await answer(replies[0]!, 'answer');
        const session = createChatSession({ config });
        const leave = attachSession(w.el, session);
        await settle(10);
        expect(w.state.list).toEqual([]);
        session.append({ id: 'f', role: 'user', content: 'of the session', timestamp: 1 });
        await settle(10);
        expect(said(w.state.list)).toEqual(['of the session']);
        leave();
        await settle(10);
        expect(w.state.list).toEqual([]);
        expect(said(session.getMessages())).toEqual(['of the session']);
    });

    it('a framework’s list follows a session emptied by code', async () => {
        const { config, replies } = app();
        const client = new AparteClient({ config });
        client.start();
        undo.push(() => client.stop());
        const w = wrapper(config);
        undo.push(w.unbind);
        tell(w.el, 'aparte-send', { content: 'mine', targetId: 'w' });
        await settle(20);
        await answer(replies[0]!, 'answer');
        sessionOf(w.el)!.setMessages([]);
        await settle(10);
        expect(w.state.list).toEqual([]);
    });
});

describe('a reply cut before it said much', () => {
    it('Stop while the key is read says that the person did', async () => {
        const { config } = app();
        const session = createChatSession({ config, keyResolver: async () => { await settle(20); return 'k'; } } as never);
        const turn = session.send('hi');
        await settle(5);
        session.stop();
        await turn;
        expect(session.getMessages().at(-1)).toMatchObject({ role: 'assistant', status: 'completed', interrupted: 'user' });
    });

    it('a wrapper unmounted while the first message is still creating its conversation: what had come is saved', async () => {
        const { config, replies } = app();
        const disk = new Disk();
        const manager = new AparteConversationManager(disk.adapter() as never);
        await manager.init();
        config.setConversationManager(manager);
        disk.slow = 60;
        const client = new AparteClient({ config });
        client.start();
        undo.push(() => client.stop());
        const w = wrapper(config);
        tell(w.el, 'aparte-send', { content: 'hi', targetId: 'w' });
        await vi.waitFor(() => expect(replies).toHaveLength(1));
        replies[0]!.say('half');
        await settle(10);
        w.unbind();
        w.el.remove();
        await vi.waitFor(() => expect([...disk.rows.keys()].map((id) => disk.said(id))).toEqual([['hi', 'half']]), 2000);
    });
});

it('the arrows under a person’s message speak of versions, those under a reply of responses', async () => {
    const page = await chatPage({ kept: false });
    await answer(await page.send('one'), 'a1');
    tell(page.viewport, 'aparte-edit', { messageId: page.viewport.getMessages()[0]!.id, content: 'two', targetId: 'a' });
    await settle(20);
    await answer(page.replies[1]!, 'a2');
    const bubbles = page.chat.querySelectorAll<HTMLElement & { setSiblings(count: number, index: number): void }>('aparte-chat-bubble');
    bubbles[1]!.setSiblings(2, 1); // its arrows are drawn once it has two
    const name = (at: number): string | null => bubbles[at]!.querySelector('.aparte-branch-prev button')!.getAttribute('aria-label');
    expect([name(0), name(1)]).toEqual(['Previous version', 'Previous response']);
});
