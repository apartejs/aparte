/**
 * What the parent does with its own list is obeyed: a clear, an undo, a conversation it keeps itself and brings back.
 */
import { createRef, useState } from 'react';
import { afterEach, expect, it } from 'vitest';
import { act, cleanup, render } from '@testing-library/react';
import { registerAllComponents, type AparteChatImperativeApi, type AparteMessage } from '@aparte/core';
import { AparteChat } from '../components/AparteChat';
import { slowBench } from './a-slow-store';
import { pick, read, send, wait } from './what-a-person-does';

registerAllComponents();
const undo: (() => void)[] = [];
afterEach(() => { cleanup(); for (const u of undo.splice(0)) u(); });
const said = (id: string): AparteMessage => ({ id, role: 'user', content: id, timestamp: 1 });

/** A parent whose list is `messages`; `follows`: it takes back what the chat reports. */
function parent(w: ReturnType<typeof slowBench>, first: AparteMessage[], follows: boolean) {
    let set!: (m: AparteMessage[]) => void;
    const chat = createRef<AparteChatImperativeApi>();
    const App = () => {
        const [list, setList] = useState(first);
        set = setList;
        return <AparteChat ref={chat as never} config={w.config} messages={list} onMessagesChange={follows ? setList : undefined} />;
    };
    const { container } = render(<App />);
    return { container, chat, give: async (m: AparteMessage[]) => { act(() => set(m)); await wait(); } };
}

it('an app with no store of ours opens A, B, then A again: its messages are there each time', async () => {
    const w = slowBench();
    let go!: (id: string) => Promise<void>;
    const App = () => {
        const [id, setId] = useState('A');
        const [list, setList] = useState<AparteMessage[]>([said('A')]);
        go = async (next) => { act(() => setId(next)); await wait(); act(() => setList([said(next)])); await wait(); };
        return <AparteChat config={w.config} conversationId={id} messages={list} onMessagesChange={setList} />;
    };
    const { container } = render(<App />);
    await wait();
    const seen: string[][] = [];
    for (const id of ['A', 'B', 'A']) { await go(id); seen.push(read(container)); }
    expect(seen).toEqual([['A'], ['B'], ['A']]);
});

it('"New chat", then the transcript put back by the app', async () => {
    const w = slowBench();
    w.put('c1', 'one', 'ONE');
    await w.open();
    undo.push(() => w.client.stop());
    const p = parent(w, [], false);
    await wait();
    await p.give([said('a'), said('b')]);
    await pick('c1');
    await pick(null);
    await p.give([said('a'), said('b')]);
    expect(read(p.container)).toEqual(['a', 'b']);
});

it('a clear of messages the app appended itself', async () => {
    const p = parent(slowBench(), [], false);
    await wait();
    act(() => { p.chat.current!.appendMessage(said('from the app')); });
    await wait();
    await p.give([]);
    expect(read(p.container)).toEqual([]);
});

it.each([['a parent that follows the chat', true], ['one that does not', false]])('a clear during a reply, by %s', async (_who, follows) => {
    const w = slowBench();
    w.client.start();
    undo.push(() => w.client.stop());
    const p = parent(w, [], follows);
    await wait();
    const reply = await send(w, p.container, 'q1');
    reply.say('hello');
    await wait();
    expect(read(p.container)).toEqual(['q1', 'hello']);
    await p.give([]);
    expect(read(p.container)).toEqual([]);
});

it('a reply that was finished, taken up again by the app in its own list: its words come', async () => {
    const reply = (content: string, status: 'completed' | 'streaming'): AparteMessage => ({ id: 'r', role: 'assistant', content, timestamp: 2, status });
    const p = parent(slowBench(), [said('q'), reply('one', 'completed')], false);
    await wait();
    await p.give([said('q'), reply('one and more', 'streaming')]);
    expect(read(p.container)).toEqual(['q', 'one and more']);
});
