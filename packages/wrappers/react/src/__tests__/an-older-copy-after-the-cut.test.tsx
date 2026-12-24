/**
 * The parent holds the list. The chat is hidden during a reply (`<Activity>`), which is cut, and said so in that list; it is shown
 * again. A copy made while the reply was being written comes back only then (a slow save).
 */
import { Activity, useState } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { act, cleanup, render } from '@testing-library/react';
import { registerAllComponents, type AparteMessage } from '@aparte/core';
import { AparteChat } from '../components/AparteChat';
import { said, slowBench } from './a-slow-store';
import { read, send, wait } from './what-a-person-does';

registerAllComponents();
const undo: (() => void)[] = [];
afterEach(() => { cleanup(); for (const u of undo.splice(0)) u(); });

it.runIf(typeof Activity !== 'undefined')('the reply is still the one that was cut, and the model reads it', async () => {
    const w = slowBench();
    w.client.start();
    undo.push(() => w.client.stop());
    let show!: (on: boolean) => void, slow: (() => void) | null = null;
    const App = () => {
        const [on, set] = useState(true);
        const [list, setList] = useState<AparteMessage[]>([]);
        show = set;
        const back = (now: AparteMessage[]): void => {
            const copy = structuredClone(now);
            if (slow === null && said(copy.at(-1)) === 'half') slow = () => setList(copy);
            else setList(copy);
        };
        return <Activity mode={on ? 'visible' : 'hidden'}><AparteChat config={w.config} messages={list} onMessagesChange={back} /></Activity>;
    };
    const { container } = render(<App />);
    await wait();
    const reply = await send(w, container, 'q1');
    reply.say('half');
    await vi.waitFor(() => expect(slow).not.toBeNull());
    reply.say(' more');
    await wait(60);
    act(() => show(false));
    await wait();
    act(() => show(true));
    await wait();
    act(() => slow!());
    await wait();
    const shown = read(container), note = container.textContent!.includes('This reply was interrupted');
    (await send(w, container, 'q2')).end();
    expect({ shown, note, asked: w.requests.at(-1)!.messages.map((m) => m.content) }).toEqual({ shown: ['q1', 'half more'], note: true, asked: ['q1', 'half more', 'q2'] });
});
