/**
 * What the chat adds is kept in a list the app builds before it hears of it (`what-the-parent-was-not-told`). Not where the app says
 * something else: it writes the question itself, it shows another conversation, it empties its list.
 */
import { useState } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { registerAllComponents, type AparteMessage } from '@aparte/core';
import { AparteChat } from '../components/AparteChat';
import { useAparteChat } from '../hooks/useAparteChat';
import { said, slowBench } from './a-slow-store';
import { composerOf, read as readAll } from './what-a-person-does';
import { noAct, wait, writesIn } from './a-page-that-holds-the-list';

registerAllComponents();
beforeAll(noAct);
const undo: (() => void)[] = [];
afterEach(() => { cleanup(); for (const u of undo.splice(0)) u(); });
/** Without the bubble of the reply that is awaited. */
const read = (chat: ParentNode): string[] => readAll(chat).filter(Boolean);
const talk = (id: string, ...texts: string[]): AparteMessage[] =>
    texts.map((content, i) => ({ id: `${id}-${i}`, role: i % 2 ? 'assistant' : 'user', content, status: 'completed', timestamp: i + 1 } as AparteMessage));
const ask = async (chat: ParentNode, text: string): Promise<void> => {
    composerOf(chat).setValue(text);
    await wait(10);
    composerOf(chat).submit();
    await wait(10);
};
const gives = { 'the very list': (l: AparteMessage[]) => l, 'rows.map': (l: AparteMessage[]) => l.map((m) => ({ ...m })) };

describe.each(Object.keys(gives) as (keyof typeof gives)[])('an app with no manager, a list per conversation (%s)', (kind) => {
    it.each([['another one', 'B', ['two', 'TWO']], ['a new one', 'C', []]] as const)('%s is opened before the reply begins: the question is not in it', async (_what, to, holds) => {
        const w = slowBench();
        w.client.start();
        w.config.setKeyProvider(async () => { await wait(60); return 'k'; });
        undo.push(() => w.client.stop());
        let go!: (id: string) => void;
        const App = () => {
            const [id, setId] = useState('A');
            const [lists, setLists] = useState<Record<string, AparteMessage[]>>({ A: talk('a', 'one', 'ONE'), B: talk('b', 'two', 'TWO'), C: [] });
            go = setId;
            return <AparteChat config={w.config} messages={gives[kind](lists[id]!)} onMessagesChange={(m) => setLists((all) => ({ ...all, [id]: m }))} />;
        };
        const { container } = render(<App />);
        await wait(60);
        await ask(container, 'q');
        const asked = read(container);
        go(to);
        await vi.waitFor(() => expect(read(container)).toEqual(holds));
        // And it stays so.
        await wait(20);
        expect({ asked, shown: read(container) }).toEqual({ asked: ['one', 'ONE', 'q'], shown: holds });
    });
});

describe('an app whose own loop writes in the list it holds', () => {
    it.each([['under an id of its own', false], ['under the id the chat gave it', true]] as const)('it writes the question itself, %s: it is there once', async (_id, given) => {
        const App = () => {
            const chat = useAparteChat();
            const answer = async (question: string, id: string, n: number): Promise<void> => {
                const reply = `r${n}`;
                chat.setMessages((l) => [...l, { id, role: 'user', content: question, timestamp: 1 }, { id: reply, role: 'assistant', content: '', status: 'streaming', timestamp: 2 } as AparteMessage]);
                await wait(20);
                chat.setMessages((l) => l.map((m) => (m.id === reply ? { ...m, content: `the answer ${n}`, status: 'completed' as const } : m)));
            };
            const [asked] = useState({ n: 0 });
            return <AparteChat ref={chat.ref} messages={chat.messages} onMessagesChange={chat.setMessages} onMessageSent={(sent) => {
                const n = ++asked.n, { messageId } = sent as { messageId?: string };
                if (given) queueMicrotask(() => { void answer(sent.content, messageId!, n); }); else void answer(sent.content, `own-${n}`, n);
            }} />;
        };
        const { container } = render(<App />);
        await wait();
        for (const q of ['q1', 'q2']) { await ask(container, q); await wait(80); }
        expect(read(container)).toEqual(['q1', 'the answer 1', 'q2', 'the answer 2']);
    });

    it('it adds a notice before the reply begins: the question stays, and stands before it', async () => {
        const w = slowBench();
        w.client.start();
        w.config.setKeyProvider(async () => { await wait(60); return 'k'; });
        undo.push(() => w.client.stop());
        let chat!: ReturnType<typeof useAparteChat>;
        const App = () => {
            chat = useAparteChat(talk('a', 'one', 'ONE'));
            return <AparteChat ref={chat.ref} config={w.config} messages={chat.messages} onMessagesChange={chat.setMessages} />;
        };
        const { container } = render(<App />);
        await wait();
        await ask(container, 'q');
        // The app has the question: on a slow machine its render takes longer than `ask` waits.
        await vi.waitFor(() => expect(chat.messages.map(said)).toContain('q'));
        chat.setMessages((l) => [...l, { id: 'n', role: 'assistant', content: 'a notice', timestamp: 9 } as AparteMessage]);
        await wait(20);
        expect(read(container)).toEqual(['one', 'ONE', 'q', 'a notice']);
    });
});

it.each([['during the reply', false], ['after it', true]] as const)('New chat empties the list of the app while the store still creates the first conversation, %s', async (_when, over) => {
    const w = slowBench();
    writesIn(w, 300);
    await w.open();
    undo.push(() => w.client.stop());
    let fresh!: () => void, held!: () => string[];
    const App = () => {
        const chat = useAparteChat();
        const [id, setId] = useState<string | null>(null);
        fresh = () => { setId(null); chat.setMessages([]); };
        held = () => chat.messages.map(said);
        return <AparteChat ref={chat.ref} config={w.config} conversationId={id} onConversationCreated={setId} messages={chat.messages} onMessagesChange={chat.setMessages} />;
    };
    const { container } = render(<App />);
    await wait();
    await ask(container, 'q1');
    await wait(30);
    w.replies[0]!.say('half');
    await wait(30);
    if (over) { w.replies[0]!.end(); await wait(30); }
    const before = read(container);
    fresh();
    await wait(60);
    expect({ before, shown: read(container), held: held() }).toEqual({ before: ['q1', 'half'], shown: [], held: [] });
});
