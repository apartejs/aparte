/**
 * The app holds the list, and hands `rows.map(toMessage)`: a new array at each of its renders. The person opens a conversation the
 * store is slow to read, and asks for a new chat before it has come; or the store cannot read it. The chat is empty, and what the
 * conversation left before holds does not come back in it.
 */
import { useState } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, cleanup, render } from '@testing-library/react';
import { registerAllComponents, type AparteMessage } from '@aparte/core';
import { AparteChat } from '../components/AparteChat';
import { slowBench } from './a-slow-store';
import { pick, read, send, wait } from './what-a-person-does';

registerAllComponents();
const undo: (() => void)[] = [];
beforeEach(() => { vi.spyOn(console, 'warn').mockImplementation(() => {}); });
afterEach(() => { cleanup(); for (const u of undo.splice(0)) u(); vi.restoreAllMocks(); });

it.each([['a new chat is asked for while the other conversation is read', false], ['the other conversation cannot be read', true]] as const)('%s: the new chat holds what is said in it, and nothing else', async (_what, refused) => {
    const w = slowBench({ split: true });
    w.put('c1', 'one', 'ONE');
    w.put('c2', 'two', 'TWO');
    await w.open();
    undo.push(() => w.client.stop());
    let tick!: () => void;
    const App = () => {
        const [rows, setRows] = useState<string[]>([]);
        const [, set] = useState(0);
        tick = () => set((n) => n + 1);
        return <AparteChat config={w.config} conversationId="c1" messages={rows.map((r) => JSON.parse(r) as AparteMessage)} onMessagesChange={(now) => setRows(now.map((m) => JSON.stringify(m)))} />;
    };
    const { container } = render(<App />);
    await wait(60);
    expect(read(container)).toEqual(['one', 'ONE']);
    let go = (): void => {};
    if (refused) w.refuse('full'); else go = w.hold('full');
    await pick('c2');
    await wait(60);
    if (refused) w.refuse(null); else await pick(null);
    await wait(60);
    act(() => tick()); // the parent draws again, for a reason of its own
    await wait(60);
    const shown = read(container);
    const before = new Set(w.disk.keys());
    const reply = await send(w, container, 'hello');
    reply.say('hi');
    reply.end();
    await wait(60);
    go();
    await wait(60);
    const made = [...w.disk.keys()].filter((id) => !before.has(id));
    expect({ shown, kept: made.map((id) => w.kept(id)), asked: w.requests.at(-1)!.messages.map((m) => m.content) }).toEqual({ shown: [], kept: [['hello', 'hi']], asked: ['hello'] });
});
