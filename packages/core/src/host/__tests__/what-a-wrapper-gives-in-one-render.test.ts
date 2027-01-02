/** @vitest-environment jsdom */
/**
 * A framework hands its props to the host one after the other, and in an order of its own: a config, a
 * session, a conversation, changed together by the app, arrive apart. What the chat shows in the end does
 * not depend on that order, and the parent's list never says less than the chat did.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import '../../index.js';
import { AparteChatHost } from '../aparte-chat-host.js';
import { AparteClient } from '../../client/aparte-client.js';
import { configFor, type Reply } from '../../client/__tests__/chat-page.js';
import { AparteConversationManager } from '../../conversations/conversation-manager.js';
import { Disk, saved, settle, words } from '../../conversations/__tests__/saved-pages.js';
import { createChatSession } from '../../session/create-chat-session.js';
import type { AparteChatViewport } from '../../components/viewport/aparte-chat-viewport.js';
import type { AparteComposer } from '../../components/composer/aparte-composer.js';
import type { AparteChatRequest } from '../../types/chat.js';
import type { AparteMessage } from '../../types/models.js';

const undo: (() => void)[] = [];
afterEach(() => { for (const u of undo.splice(0).reverse()) u(); document.body.innerHTML = ''; vi.restoreAllMocks(); });
const said = (list: readonly AparteMessage[]): string[] => list.map((m) => (m.role === 'user' ? m.content ?? '' : words(m)));

/** One workspace: its conversations on a disk, its config, a client that answers for it. */
async function space(...ids: string[]) {
    const disk = new Disk();
    for (const id of ids) disk.rows.set(id, saved(id, `start ${id}`));
    const requests: AparteChatRequest[] = [], replies: Reply[] = [];
    const config = configFor(requests, replies);
    const manager = new AparteConversationManager(disk.adapter() as never);
    await manager.init();
    config.setConversationManager(manager);
    const client = new AparteClient({ config });
    client.start();
    undo.push(() => client.stop());
    return { disk, config, manager, requests, replies, titles: () => manager.conversations.map((c) => c.id) };
}

let chats = 0;
function wrapper(options: ConstructorParameters<typeof AparteChatHost>[1] = {}, list: AparteMessage[] = []) {
    const el = document.createElement('div');
    el.id = `w${++chats}`;
    el.setAttribute('data-aparte-chat', '');
    const viewport = document.createElement('aparte-chat-viewport') as AparteChatViewport;
    (el as unknown as { viewport: unknown }).viewport = viewport;
    const composer = document.createElement('aparte-composer') as AparteComposer;
    composer.setAttribute('target', el.id);
    el.append(viewport, composer);
    document.body.append(el);
    const state = { list, told: [] as AparteMessage[][] };
    const host = new AparteChatHost({
        hostId: el.id, host: el, viewport, setMessages: (l: AparteMessage[]) => { state.list = l; }, getMessages: () => state.list,
        afterRender: (run: () => void) => { queueMicrotask(run); }, onMessagesChange: (l: AparteMessage[]) => { state.told.push(l); },
        resetComposer: () => composer.setValue(''),
    } as never, options);
    let bound: (() => void) | null = host.bind();
    undo.push(() => bound?.());
    const send = async (replies: Reply[], text: string): Promise<Reply> => {
        const n = replies.length;
        composer.setValue(text);
        composer.submit();
        await vi.waitFor(() => expect(replies).toHaveLength(n + 1));
        await settle();
        return replies.at(-1)!;
    };
    return { el, host, state, composer, send, shown: () => said(host.getMessages()), unbind: () => { bound?.(); bound = null; }, bind: () => { bound = host.bind(); } };
}

/** Every order the props of one render can arrive in. */
const orders = <T,>(all: T[]): T[][] => (all.length < 2 ? [all] : all.flatMap((one, i) => orders([...all.slice(0, i), ...all.slice(i + 1)]).map((rest) => [one, ...rest])));

describe('the session goes, and a conversation is to be shown', () => {
    it.each(orders(['session', 'conversation']))('given in the same render (%s, then %s): it opens, and the next message is kept in it', async (...order) => {
        const w = await space('c2');
        const chat = wrapper({ config: w.config, session: createChatSession({ config: w.config }), conversationId: null });
        await settle();
        for (const what of order) {
            if (what === 'session') chat.host.setSession(undefined);
            else void chat.host.syncConversationId('c2');
        }
        await settle();
        expect(chat.shown()).toEqual(['start c2']);
        (await chat.send(w.replies, 'q')).end();
        await settle(20);
        expect(w.titles()).toEqual(['c2']);
    });

    it('the one the chat was given all along comes back', async () => {
        const w = await space('c1');
        const chat = wrapper({ config: w.config, conversationId: 'c1' });
        await settle();
        vi.spyOn(console, 'warn').mockImplementation(() => { /* a session beside a conversation: said, and not the matter here */ });
        chat.host.setSession(createChatSession({ config: w.config }));
        await settle();
        expect(chat.shown()).toEqual([]);
        chat.host.setSession(undefined);
        await settle();
        expect(chat.shown()).toEqual(['start c1']);
        (await chat.send(w.replies, 'q')).end();
        await settle(20);
        expect(w.titles()).toEqual(['c1']);
    });

    it('a chat that was given none stays empty', async () => {
        const w = await space('c1');
        const chat = wrapper({ config: w.config });
        chat.host.setSession(createChatSession({ config: w.config }));
        await settle();
        chat.host.setSession(undefined);
        await settle();
        expect(chat.shown()).toEqual([]);
    });
});

describe('another workspace: its config and one of its conversations, in one render', () => {
    it.each(orders(['config', 'conversation']).flatMap((order) => [[...order, 'at rest'], [...order, 'during a reply']]))('%s, then %s, %s: the conversation is shown, and nothing is said', async (...given) => {
        const [here, there] = [await space('c1'), await space('d1')];
        const chat = wrapper({ config: here.config, conversationId: 'c1' });
        await settle();
        const warned = vi.spyOn(console, 'warn').mockImplementation(() => { /* read below */ });
        if (given[2] === 'during a reply') { (await chat.send(here.replies, 'q1')).say('half'); await settle(); }
        for (const what of given.slice(0, 2)) {
            if (what === 'config') chat.host.setConfig(there.config);
            else void chat.host.syncConversationId('d1');
        }
        await settle(20);
        expect(chat.shown()).toEqual(['start d1']);
        (await chat.send(there.replies, 'q2')).end();
        await settle(20);
        expect(there.titles()).toEqual(['d1']);
        expect(here.titles()).toEqual(['c1']);
        // The config first is the order a wrapper keeps: then no id is asked of a manager that cannot know it.
        if (given[0] === 'config') expect(warned).not.toHaveBeenCalled();
    });
});

describe('the list the parent holds', () => {
    it('is not emptied by a session closed as its chat leaves', async () => {
        const w = await space();
        const session = createChatSession({ config: w.config });
        const chat = wrapper({ session });
        await settle();
        const reply = await chat.send(w.replies, 'q1');
        reply.say('r1');
        reply.end();
        await settle(20);
        expect(said(chat.state.told.at(-1)!)).toEqual(['q1', 'r1']);
        // The component that made it goes first: Vue's hook, or an effect of the app's own in React.
        session.dispose();
        chat.unbind();
        await settle();
        expect(said(chat.state.told.at(-1)!)).toEqual(['q1', 'r1']);
    });

    it('says that the chat is empty when its session is closed and it stays', async () => {
        const w = await space();
        const session = createChatSession({ config: w.config, initial: [{ id: 'm', role: 'user', content: 'mine', timestamp: 1 }] });
        const chat = wrapper({ session });
        await settle();
        session.dispose();
        await settle();
        expect(chat.shown()).toEqual([]);
        expect(chat.state.told.at(-1)).toEqual([]);
    });

    it('says, as the disk does, that a reply was cut when its chat left during it, to the next chat given it', async () => {
        const w = await space();
        const chat = wrapper({ config: w.config });
        await settle();
        (await chat.send(w.replies, 'q1')).say('half');
        await settle(20);
        const list = chat.state.told.at(-1)!, times = chat.state.told.length;
        chat.unbind();
        await settle(20);
        // Not behind the back of its parent, which may hold the list of another conversation by now.
        expect(chat.state.told).toHaveLength(times);
        const next = wrapper({ config: w.config }, list);
        await settle(20);
        const [kept, disk] = [next.state.told.at(-1)!.at(-1)!, w.manager.conversations[0]!.messages.at(-1)!];
        expect(words(kept)).toBe('half');
        expect({ status: kept.status, interrupted: kept.interrupted, streaming: Boolean(kept.isStreaming) }).toEqual({ status: disk.status, interrupted: disk.interrupted, streaming: false });
        expect(kept.interrupted).toBe('page');
    });
});

describe('what the developer is told', () => {
    it.each(orders(['session', 'conversation']))('nothing, of a chat that takes a session and drops its conversation in one render (%s, then %s)', async (...order) => {
        const w = await space('c1');
        const chat = wrapper({ config: w.config, conversationId: 'c1' });
        await settle();
        const warned = vi.spyOn(console, 'warn').mockImplementation(() => { /* read below */ });
        for (const what of order) {
            if (what === 'session') chat.host.setSession(createChatSession({ config: w.config }));
            else void chat.host.syncConversationId(null);
        }
        await settle();
        expect(warned).not.toHaveBeenCalled();
    });

    it('nothing, of two chats that change sessions in one render', async () => {
        const w = await space();
        const [a, b] = [createChatSession({ config: w.config }), createChatSession({ config: w.config })];
        const [one, two] = [wrapper({ session: a }), wrapper({ session: b })];
        await settle();
        const warned = vi.spyOn(console, 'warn').mockImplementation(() => { /* read below */ });
        one.host.setSession(b);
        two.host.setSession(a);
        await settle();
        expect(warned).not.toHaveBeenCalled();
        // The one that takes it first, then the one that gives it up.
        two.host.setSession(b);
        one.host.setSession(undefined);
        await settle();
        expect(warned).not.toHaveBeenCalled();
    });

    it('that a session shown in a chat was taken by another one, when the first still holds it', async () => {
        const w = await space();
        const session = createChatSession({ config: w.config });
        wrapper({ session });
        await settle();
        const warned = vi.spyOn(console, 'warn').mockImplementation(() => { /* read below */ });
        wrapper({ session });
        await settle();
        expect(warned.mock.calls.flat().join(' ')).toContain('shown in another chat of the page');
    });
});

describe('bound again to the elements it had', () => {
    it('it shows the conversation it showed, what was typed stays, and no second conversation is made', async () => {
        const w = await space();
        const chat = wrapper({ config: w.config });
        await settle();
        const reply = await chat.send(w.replies, 'q1');
        reply.say('r1');
        reply.end();
        await settle(20);
        chat.composer.setValue('not sent yet');
        chat.unbind();
        await settle();
        chat.bind();
        await settle(20);
        expect(chat.shown()).toEqual(['q1', 'r1']);
        expect(chat.composer.value).toBe('not sent yet');
        (await chat.send(w.replies, 'q2')).end();
        await settle(20);
        expect(w.titles()).toHaveLength(1);
    });
});

describe('"New chat" picked in the list, which no prop hears of', () => {
    const newChat = (): boolean => window.dispatchEvent(new CustomEvent('aparte-conversation-select', { detail: { id: null } }));

    it('a session shown then taken away does not bring the conversation back', async () => {
        const w = await space('c1');
        const chat = wrapper({ config: w.config, conversationId: 'c1' });
        await settle();
        newChat();
        await settle();
        expect(chat.shown()).toEqual([]);
        vi.spyOn(console, 'warn').mockImplementation(() => { /* a session beside a conversation */ });
        chat.host.setSession(createChatSession({ config: w.config }));
        await settle();
        chat.host.setSession(undefined);
        await settle();
        expect(chat.shown()).toEqual([]);
    });

    it('bound again, the chat is still new, and its draft is there', async () => {
        const w = await space();
        const chat = wrapper({ config: w.config });
        await settle();
        const reply = await chat.send(w.replies, 'q1');
        reply.end();
        await settle(20);
        newChat();
        await settle();
        chat.composer.setValue('of the new one');
        chat.unbind();
        chat.bind();
        await settle(20);
        expect(chat.shown()).toEqual([]);
        expect(chat.composer.value).toBe('of the new one');
    });
});

it('bound again, another conversation opened then takes its own draft place', async () => {
    const w = await space('c1', 'c2');
    const chat = wrapper({ config: w.config, conversationId: 'c1' });
    await settle();
    chat.composer.setValue('of c1');
    chat.unbind();
    chat.bind();
    await settle();
    expect(chat.composer.value).toBe('of c1');
    await chat.host.syncConversationId('c2');
    await settle();
    expect(chat.composer.value).toBe('');
});

it('no conversation, named while its manager still loads: the one asked for before does not open', async () => {
    const disk = new Disk();
    disk.rows.set('d1', saved('d1', 'start d1'));
    disk.slow = 20;
    const config = configFor([], []);
    const manager = new AparteConversationManager(disk.adapter() as never);
    config.setConversationManager(manager);
    const loading = manager.init();
    const chat = wrapper({ config, conversationId: 'd1' });
    void chat.host.syncConversationId(null);
    await loading;
    await settle(60);
    expect(chat.shown()).toEqual([]);
});

it('a token stream cut as its chat leaves: the next chat given the list says it ended', async () => {
    const chat = wrapper();
    chat.host.appendMessage({ id: 'r', role: 'assistant', content: '', timestamp: 1, isStreaming: true });
    let more!: (t: string) => void;
    const tokens = (async function* () { for (;;) yield await new Promise<string>((r) => { more = r; }); })();
    void chat.host.streamTokens('r', tokens);
    await settle();
    more('half');
    await settle(0);
    more(' more');
    const list = chat.state.list;
    chat.unbind();
    await settle(20);
    const next = wrapper({}, list);
    await settle(20);
    const kept = next.state.told.at(-1)!.at(-1)!;
    expect(kept.content).toBe('half');
    expect({ status: kept.status, interrupted: kept.interrupted, streaming: Boolean(kept.isStreaming) }).toEqual({ status: 'completed', interrupted: 'page', streaming: false });
});

describe('a reply cut with its chat, in the list its parent keeps', () => {
    /** A chat leaves during its reply; its parent holds the list as it was told last. */
    const left = async () => {
        const w = await space();
        const chat = wrapper({ config: w.config });
        await settle();
        (await chat.send(w.replies, 'q1')).say('half');
        await settle(20);
        const list = chat.state.told.at(-1)!;
        return { w, chat, list };
    };
    const end = (m: AparteMessage) => [words(m), m.status, m.interrupted];

    it('one that its owner went on writing is not taken back to where it was cut', async () => {
        const { w, chat, list } = await left();
        chat.unbind();
        const reply = list.at(-1)!;
        const more = [...list.slice(0, -1), { ...reply, segments: reply.segments!.map((s) => ({ ...s, content: 'half and the rest' })) } as AparteMessage];
        const next = wrapper({ config: w.config }, more);
        await settle(20);
        expect([words(next.host.getMessages().at(-1)!), next.state.told]).toEqual(['half and the rest', []]);
    });

    it('stays cut when its parent hands the older copy back, in an array of its own', async () => {
        const { w, chat, list } = await left();
        chat.unbind();
        const next = wrapper({ config: w.config }, list);
        await settle(20);
        next.state.list = list.map((m) => ({ ...m }));
        next.host.syncBubbles();
        await settle(20);
        expect(end(next.host.getMessages().at(-1)!)).toEqual(['half', 'completed', 'page']);
    });

    it('is taken by a chat that shows it already, and by the one given the list of the chat that left', async () => {
        const { w, chat, list } = await left();
        const beside = wrapper({ config: w.config }, list);
        await settle(20);
        chat.unbind();
        await settle(20);
        expect(end(beside.host.getMessages().at(-1)!)).toEqual(['half', 'completed', 'page']);
        const next = wrapper({ config: w.config }, list);
        await settle(20);
        expect(end(next.state.told.at(-1)!.at(-1)!)).toEqual(['half', 'completed', 'page']);
    });
});
