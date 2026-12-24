/** The app adds a message to the list it holds, and the person clicks the conversation that is already open: the message stays. */
import { useState } from 'react';
import { afterEach, beforeAll, expect, it } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { registerAllComponents, type AparteMessage } from '@aparte/core';
import { AparteChat } from '../components/AparteChat';
import { slowBench } from './a-slow-store';
import { read } from './what-a-person-does';
import { noAct, pick, putWhole, wait } from './a-page-that-holds-the-list';

registerAllComponents();
beforeAll(noAct);
const undo: (() => void)[] = [];
afterEach(() => { cleanup(); for (const u of undo.splice(0)) u(); });

it('on the screen, and on the disk', async () => {
    const w = slowBench();
    putWhole(w, 'c1', 'one', 'ONE');
    await w.open();
    undo.push(() => w.client.stop());
    let set!: (change: (l: AparteMessage[]) => AparteMessage[]) => void;
    const App = () => {
        const [list, setList] = useState<AparteMessage[]>([]);
        set = setList;
        return <AparteChat config={w.config} conversationId="c1" messages={list} onMessagesChange={setList} />;
    };
    const { container } = render(<App />);
    await wait(60);
    set((l) => [...l, { id: 'n', role: 'assistant', content: 'a notice', timestamp: 9 } as AparteMessage]);
    await wait(60);
    const added = read(container);
    await pick('c1');
    await wait(60);
    const shown = read(container);
    await pick(null);
    await wait(60);
    expect({ added, shown, c1: w.kept('c1') }).toEqual({ added: ['one', 'ONE', 'a notice'], shown: ['one', 'ONE', 'a notice'], c1: ['one', 'ONE', 'a notice'] });
});
