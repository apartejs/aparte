/**
 * What an app changes around a chat, in one render: its session, its conversation, its config, the chat
 * itself. The same file in each wrapper: a framework hands its props over in an order of its own, and the
 * chat must not depend on it.
 */
import { expect, vi } from 'vitest';
import { AparteClient, aparteGlobalConfig, createChatSession, type AparteChatSession, type AparteConfig, type AparteMessage } from '@aparte/core';
import { said, sessionBench, type Reply } from './a-session-bench';

export interface ChatProps {
    /** Its identity on the page. */
    key: string;
    session?: AparteChatSession | undefined;
    conversationId?: string | null;
    config?: AparteConfig | undefined;
    /** The component makes its session with the wrapper's own hook, and closes it as it goes. */
    makes?: AparteConfig;
}
export interface ChatsPage {
    root: ParentNode;
    show(chats: ChatProps[]): Promise<unknown>;
    /** What each chat told its parent through the messages event, last one last. */
    told: Map<string, AparteMessage[][]>;
    unmount(): void;
}
export type OpenChats = (chats: ChatProps[]) => Promise<ChatsPage>;

const wait = (ms = 30): Promise<void> => new Promise((r) => { setTimeout(r, ms); });
type Composer = HTMLElement & { value: string; setValue(v: string): void; submit(): void };
const chatsOf = (page: ChatsPage): HTMLElement[] => [...page.root.querySelectorAll<HTMLElement>('[data-aparte-chat]')];
const composerOf = (chat: ParentNode): Composer => chat.querySelector<Composer>('aparte-composer')!;
/** What a person reads, a line per message. */
const read = (chat: ParentNode): string[] => [...chat.querySelectorAll('aparte-chat-bubble')].map((b) => [...b.querySelectorAll('.aparte-segments, .aparte-content')].map((e) => e.textContent?.trim()).join(''));
const lines = (list: readonly AparteMessage[] | undefined): string[] => (list ?? []).map(said);

/** One workspace: its conversations, its config, and a client that answers for it. */
async function space(...titles: string[]) {
    const bench = sessionBench();
    await bench.manager.init();
    bench.config.setConversationManager(bench.manager);
    const ids: string[] = [];
    for (const title of titles) {
        const { id } = await bench.manager.createNew(title);
        await bench.manager.addMessage(id, { id: `${title}-0`, role: 'user', content: `start ${title}`, timestamp: 1 });
        ids.push(id);
    }
    bench.manager.clearActive();
    const client = new AparteClient({ config: bench.config });
    client.start();
    const session = (): AparteChatSession => createChatSession({ config: bench.config });
    return { ...bench, ids, session, kept: () => bench.manager.conversations.map((c) => c.id).sort(), close: () => client.stop() };
}
const send = async (replies: Reply[], chat: ParentNode, text: string): Promise<Reply> => {
    const n = replies.length;
    composerOf(chat).setValue(text);
    composerOf(chat).submit();
    await vi.waitFor(() => expect(replies).toHaveLength(n + 1));
    return replies.at(-1)!;
};
const quiet = () => vi.spyOn(console, 'warn').mockImplementation(() => { /* read by the test */ });

export async function theSessionGoesAndAConversationOpens(open: OpenChats): Promise<void> {
    const w = await space('c1', 'c2'), [c1, c2] = w.ids as [string, string];
    const page = await open([{ key: 'a', config: w.config, session: w.session(), conversationId: null }]);
    await wait();
    const [chat] = chatsOf(page);
    await page.show([{ key: 'a', config: w.config, conversationId: c2 }]);
    await wait();
    expect(read(chat!)).toEqual(['start c2']);
    (await send(w.replies, chat!, 'more')).end();
    await wait();
    expect(w.kept()).toEqual([c1, c2].sort());
    // Given all along, and a session shown over it for a while.
    await page.show([{ key: 'a', config: w.config, conversationId: c1 }]);
    await wait();
    quiet();
    await page.show([{ key: 'a', config: w.config, conversationId: c1, session: w.session() }]);
    await wait();
    expect(read(chat!)).toEqual([]);
    await page.show([{ key: 'a', config: w.config, conversationId: c1 }]);
    await wait();
    expect(read(chat!)).toEqual(['start c1']);
    page.unmount();
    w.close();
    vi.restoreAllMocks();
}

export async function anotherWorkspace(open: OpenChats, busy: boolean): Promise<void> {
    const [here, there] = [await space('c1'), await space('d1')];
    const page = await open([{ key: 'a', config: here.config, conversationId: here.ids[0]! }]);
    await wait();
    const [chat] = chatsOf(page);
    if (busy) { (await send(here.replies, chat!, 'q1')).say('half'); await wait(); }
    const warned = quiet();
    await page.show([{ key: 'a', config: there.config, conversationId: there.ids[0]! }]);
    await wait(60);
    expect(read(chat!)).toEqual(['start d1']);
    expect(warned).not.toHaveBeenCalled();
    // What was left is where it was kept, with the half that came.
    if (busy) expect(lines(here.manager.conversations[0]!.messages)).toEqual(['start c1', 'q1', 'half']);
    page.unmount();
    here.close();
    there.close();
    vi.restoreAllMocks();
}

export async function theParentsListOutlivesTheChat(open: OpenChats, makes = true): Promise<void> {
    const w = await space();
    const page = await open([{ key: 'cut', config: w.config }, ...(makes ? [{ key: 'own', makes: w.config }] : [])]);
    await wait();
    const [cut, own] = chatsOf(page);
    if (own) {
        const reply = await send(w.replies, own, 'q1');
        reply.say('r1');
        reply.end();
        await wait();
    }
    (await send(w.replies, cut!, 'q2')).say('half');
    await wait(60);
    await page.show([]);
    await wait(60);
    // Closed with its component: the parent keeps the whole of it.
    if (own) expect(lines(page.told.get('own')!.at(-1))).toEqual(['q1', 'r1']);
    // Cut with its chat: what came is there. That it was cut is said by the next chat given the list (`twoCuts`): told
    // now, it would reach an app that shows another conversation.
    expect(said(page.told.get('cut')!.at(-1)!.at(-1)!)).toBe('half');
    page.unmount();
    w.close();
}

export async function aChatThatLeftAsksNothing(open: OpenChats): Promise<void> {
    const w = await space();
    const page = await open([{ key: 'page' }]);
    await wait();
    await page.show([{ key: 'page' }, { key: 'own', config: w.config }]);
    await wait();
    await page.show([{ key: 'page' }]);
    await wait();
    const end = new AbortController();
    const answer = aparteGlobalConfig.requestUserInput({ message: 'Which town?', schema: { type: 'string' }, signal: end.signal } as never).catch(() => 'nobody');
    await vi.waitFor(() => expect(chatsOf(page)[0]!.textContent).toContain('Which town?'));
    end.abort();
    await answer;
    page.unmount();
    w.close();
}

export async function nothingWrongIsSaid(open: OpenChats): Promise<void> {
    const w = await space('c1'), [a, b] = [w.session(), w.session()];
    const page = await open([{ key: 'one', config: w.config, conversationId: w.ids[0]! }, { key: 'two', session: b }]);
    await wait();
    const warned = quiet();
    await page.show([{ key: 'one', config: w.config, conversationId: null, session: a }, { key: 'two', session: b }]);
    await wait();
    await page.show([{ key: 'one', config: w.config, conversationId: null, session: b }, { key: 'two', session: a }]);
    await wait();
    expect(warned).not.toHaveBeenCalled();
    page.unmount();
    w.close();
    vi.restoreAllMocks();
}
