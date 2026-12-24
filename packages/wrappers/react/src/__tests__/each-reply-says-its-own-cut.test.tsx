/**
 * The parent holds the list, and draws the chat elsewhere during a reply (a panel that goes full page), then again during the next
 * one. Each reply is cut, and each says so.
 */
import { useState } from 'react';
import { afterEach, expect, it } from 'vitest';
import { act, cleanup, render } from '@testing-library/react';
import { registerAllComponents, type AparteMessage } from '@aparte/core';
import { AparteChat } from '../components/AparteChat';
import { said, slowBench } from './a-slow-store';
import { send, wait } from './what-a-person-does';

registerAllComponents();
const undo: (() => void)[] = [];
afterEach(() => { cleanup(); for (const u of undo.splice(0)) u(); });

it('both replies are marked as cut in the list of the parent', async () => {
    const w = slowBench();
    w.client.start();
    undo.push(() => w.client.stop());
    let place!: (at: number) => void, held: AparteMessage[] = [];
    const App = () => {
        const [at, setAt] = useState(0);
        const [list, setList] = useState<AparteMessage[]>([]);
        place = setAt;
        held = list;
        return <div key={at}><AparteChat config={w.config} messages={list} onMessagesChange={setList} /></div>;
    };
    const { container } = render(<App />);
    await wait();
    (await send(w, container, 'q1')).say('half of one');
    await wait();
    act(() => place(1));
    await wait();
    (await send(w, container, 'q2')).say('half of two');
    await wait();
    act(() => place(2));
    await wait();
    expect(held.filter((m) => m.role === 'assistant').map((m) => [said(m), m.status, m.interrupted]))
        .toEqual([['half of one', 'completed', 'page'], ['half of two', 'completed', 'page']]);
    expect(container.textContent!.match(/This reply was interrupted/g)).toHaveLength(2);
});
