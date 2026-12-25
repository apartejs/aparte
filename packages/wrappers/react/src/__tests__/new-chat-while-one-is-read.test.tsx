/**
 * c1 is open. The person clicks c2, whose messages are read from the store, and goes home before they are there: they press
 * New chat, or c2 cannot be read, or it is deleted meanwhile. The chat is empty, and its parent is told so: a parent left with
 * the messages of c1 brings them back in the new chat, where the model reads them.
 */
import { useState } from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { registerAllComponents, type AparteMessage } from '@aparte/core';
import { AparteChat } from '../components/AparteChat';
import { said, slowBench } from './a-slow-store';
import { read } from './what-a-person-does';
import { noAct, pick, putWhole, send, wait } from './a-page-that-holds-the-list';

registerAllComponents();
beforeAll(noAct);
beforeEach(() => { vi.spyOn(console, 'warn').mockImplementation(() => { /* the store refuses: said, and not the matter here */ }); });
const undo: (() => void)[] = [];
afterEach(() => { cleanup(); for (const u of undo.splice(0)) u(); vi.restoreAllMocks(); });

/** `rows`: the parent keeps rows of its own, and builds the list at each render. */
async function page(rows: boolean) {
    const w = slowBench({ split: true });
    putWhole(w, 'c1', 'one', 'ONE');
    putWhole(w, 'c2', 'two', 'TWO');
    await w.open();
    undo.push(() => w.client.stop());
    let held: AparteMessage[] = [], tick!: (change: (n: number) => number) => void;
    const App = () => {
        const [list, setList] = useState<AparteMessage[]>([]);
        const [, set] = useState(0);
        held = list;
        tick = set;
        return <AparteChat config={w.config} conversationId="c1" messages={rows ? list.map((m) => ({ ...m })) : list} onMessagesChange={setList} />;
    };
    const { container } = render(<App />);
    await vi.waitFor(() => expect({ shown: read(container), held: held.map(said) }).toEqual({ shown: ['one', 'ONE'], held: ['one', 'ONE'] }));
    return { ...w, container, held: () => held.map(said), again: async () => { tick((n) => n + 1); await wait(60); } };
}
type Page = Awaited<ReturnType<typeof page>>;
const ways: Record<string, (p: Page) => Promise<void>> = {
    'New chat is pressed': async (p) => { const go = p.hold('full'); await pick('c2'); await pick(null); go(); },
    'c2 cannot be read': async (p) => { p.refuse('full'); await pick('c2'); },
    'c2 is deleted meanwhile': async (p) => { const go = p.hold('full'); await pick('c2'); void p.manager.delete('c2'); await wait(); go(); },
};

describe.each(Object.keys(ways))('%s', (way) => {
    it('the parent hears that the chat is empty', async () => {
        const p = await page(false);
        await ways[way]!(p);
        await wait(60);
        expect({ shown: read(p.container), held: p.held() }).toEqual({ shown: [], held: [] });
    });
    it('a parent that builds its list, any render of it, then a question: nothing of c1 is in the new chat', async () => {
        const p = await page(true);
        await ways[way]!(p);
        await wait(60);
        await p.again();
        const shown = read(p.container);
        (await send(p, p.container, 'a new subject')).end();
        await wait(60);
        const made = [...p.disk.keys()].find((id) => id !== 'c1' && id !== 'c2')!;
        expect({ shown, asked: p.requests.at(-1)!.messages.map((m) => m.content), kept: p.kept(made)[0] })
            .toEqual({ shown: [], asked: ['a new subject'], kept: 'a new subject' });
    });
});
