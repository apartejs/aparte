/**
 * A chat in a panel, and the same conversation full page: React keeps the view that is left in an `<Activity>` (a router does so
 * between two pages). The person goes from one to the other during a reply.
 */
import { Activity, useState } from 'react';
import { afterEach, expect, it } from 'vitest';
import { act, cleanup, render } from '@testing-library/react';
import { registerAllComponents } from '@aparte/core';
import { AparteChat } from '../components/AparteChat';
import { slowBench } from './a-slow-store';
import { read, send, wait } from './what-a-person-does';

registerAllComponents();
const undo: (() => void)[] = [];
afterEach(() => { cleanup(); for (const u of undo.splice(0)) u(); });

it.runIf(typeof Activity !== 'undefined')('the words received are in the view that opens, and the model reads them', async () => {
    const w = slowBench();
    w.put('c1', 'one', 'ONE');
    await w.open();
    undo.push(() => w.client.stop());
    let go!: () => void;
    const App = () => {
        const [full, set] = useState(false);
        go = () => set(true);
        return (
            <>
                <Activity mode={full ? 'hidden' : 'visible'}><aside><AparteChat config={w.config} conversationId="c1" /></aside></Activity>
                {full && <main><AparteChat config={w.config} conversationId="c1" /></main>}
            </>
        );
    };
    const { container } = render(<App />);
    await wait();
    (await send(w, container, 'q1')).say('half');
    await wait();
    act(() => go());
    await wait(80);
    const page = container.querySelector('main')!, shown = read(page);
    (await send(w, page, 'q2')).end();
    expect({ shown, asked: w.requests.at(-1)!.messages.map((m) => m.content) }).toEqual({ shown: ['one', 'ONE', 'q1', 'half'], asked: ['one', 'ONE', 'q1', 'half', 'q2'] });
});
