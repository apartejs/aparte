/**
 * A parent saves each list it is told, then writes a copy of it back. Two saves end out of order: a copy made while the reply was
 * being written comes after its end.
 */
import { useState } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { act, cleanup, render } from '@testing-library/react';
import { registerAllComponents, type AparteMessage } from '@aparte/core';
import { AparteChat } from '../components/AparteChat';
import { said, slowBench } from './a-slow-store';
import { read, send, wait } from './what-a-person-does';

registerAllComponents();
const undo: (() => void)[] = [];
afterEach(() => { cleanup(); for (const u of undo.splice(0)) u(); });

it('the reply stays whole, on the screen and in what is saved', async () => {
    const w = slowBench();
    await w.open();
    undo.push(() => w.client.stop());
    let slow: (() => void) | null = null;
    const App = () => {
        const [list, setList] = useState<AparteMessage[]>([]);
        const back = (now: AparteMessage[]): void => {
            const copy = structuredClone(now);
            // One save takes its time: the one made of the first words.
            if (slow === null && said(copy.at(-1)) === 'half') slow = () => setList(copy);
            else setList(copy);
        };
        return <AparteChat config={w.config} messages={list} onMessagesChange={back} />;
    };
    const { container } = render(<App />);
    await wait();
    const reply = await send(w, container, 'q1');
    reply.say('half');
    await vi.waitFor(() => expect(slow).not.toBeNull());
    reply.say(' whole');
    reply.end();
    await wait(60);
    expect(read(container)).toEqual(['q1', 'half whole']);
    act(() => slow!());
    await wait();
    const shown = read(container);
    window.dispatchEvent(new CustomEvent('aparte-conversation-select', { detail: { id: null } }));
    await wait();
    expect({ shown, saved: w.manager.conversations[0]!.messages.map(said) }).toEqual({ shown: ['q1', 'half whole'], saved: ['q1', 'half whole'] });
});
