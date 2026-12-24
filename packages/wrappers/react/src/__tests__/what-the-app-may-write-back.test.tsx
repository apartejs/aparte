/** What an app may put in the conversation it shows, even with ids another conversation has: its own word is taken. */
import { useState } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, render } from '@testing-library/react';
import { registerAllComponents, type AparteConversation, type AparteMessage } from '@aparte/core';
import { AparteChat } from '../components/AparteChat';
import { said, slowBench } from './a-slow-store';
import { pick, read, wait } from './what-a-person-does';

registerAllComponents();
const undo: (() => void)[] = [];
afterEach(() => { cleanup(); for (const u of undo.splice(0)) u(); });

/** Conversations whose messages are numbered in each: `m0`, `m1`… as many servers do. */
function numbered(w: ReturnType<typeof slowBench>, id: string, ...texts: string[]): void {
    w.put(id, ...texts);
    const c = JSON.parse(w.disk.get(id)!) as AparteConversation;
    c.messages.forEach((m, i) => { m.id = `m${i}`; });
    c.tree = { headId: c.messages.at(-1)!.id, messages: c.messages.map((message, i) => ({ message, parentId: i === 0 ? null : c.messages[i - 1]!.id })) } as never;
    w.disk.set(id, JSON.stringify(c));
}

async function page(prepare: (w: ReturnType<typeof slowBench>) => void) {
    const w = slowBench();
    prepare(w);
    await w.open();
    undo.push(() => w.client.stop());
    let set!: (change: (l: AparteMessage[]) => AparteMessage[]) => void, held: AparteMessage[] = [];
    const App = () => {
        const [list, setList] = useState<AparteMessage[]>([]);
        set = setList;
        held = list;
        return <AparteChat config={w.config} conversationId="c1" messages={list} onMessagesChange={setList} />;
    };
    const { container } = render(<App />);
    await wait(60);
    return { ...w, container, held: () => held.map(said), write: async (change: (l: AparteMessage[]) => AparteMessage[]) => { act(() => set(change)); await wait(); } };
}

describe('a message the app adds to its own list, in the conversation that is open', () => {
    it('is shown and saved, when each conversation numbers its messages from zero', async () => {
        const p = await page((w) => { numbered(w, 'c1', 'one', 'ONE', 'more', 'MORE'); numbered(w, 'c2', 'two', 'TWO'); });
        await pick('c2');
        await wait(60);
        expect(p.held()).toEqual(['two', 'TWO']);
        await p.write((l) => [...l, { id: `m${l.length}`, role: 'user', content: 'said by the app', timestamp: 9 }]);
        const shown = read(p.container);
        await pick(null);
        await wait(60);
        expect({ shown, c2: p.kept('c2') }).toEqual({ shown: ['two', 'TWO', 'said by the app'], c2: ['two', 'TWO', 'said by the app'] });
    });
});

describe('the messages of a conversation taken into a new chat by the app ("go on in a new chat")', () => {
    it('are shown there', async () => {
        const p = await page((w) => { numbered(w, 'c1', 'one', 'ONE'); });
        let taken: AparteMessage[] = [];
        await p.write((l) => { taken = l; return l; });
        await pick(null);
        await wait(60);
        await p.write(() => taken.map((m) => ({ ...m })));
        expect(read(p.container)).toEqual(['one', 'ONE']);
    });
});
