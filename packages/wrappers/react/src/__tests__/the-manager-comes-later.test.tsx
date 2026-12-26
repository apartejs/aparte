/**
 * The page is opened on the address of a conversation, and its manager is registered once the store has answered, as
 * `useConversationManager().init()` does in an effect (the documented way in React).
 */
import { useEffect } from 'react';
import { afterEach, expect, it } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { registerAllComponents } from '@aparte/core';
import { AparteChat } from '../components/AparteChat';
import { useConversationManager } from '../hooks/useConversationManager';
import { slowBench } from './a-slow-store';
import { read, send, wait } from './what-a-person-does';

registerAllComponents();
const undo: (() => void)[] = [];
afterEach(() => { cleanup(); for (const u of undo.splice(0)) u(); });

it('the conversation of the address is shown, and the next message goes in it', async () => {
    const w = slowBench();
    w.put('c1', 'one', 'ONE');
    w.client.start();
    undo.push(() => w.client.stop());
    const App = () => {
        const history = useConversationManager();
        useEffect(() => { void history.init(w.manager.adapter, w.config); }, []);
        return <AparteChat config={w.config} conversationId="c1" />;
    };
    const { container } = render(<App />);
    await wait(80);
    const shown = read(container);
    (await send(w, container, 'q1')).end();
    await wait();
    expect({ shown, conversations: w.disk.size, c1: w.kept('c1').slice(0, 3) }).toEqual({ shown: ['one', 'ONE'], conversations: 1, c1: ['one', 'ONE', 'q1'] });
});
