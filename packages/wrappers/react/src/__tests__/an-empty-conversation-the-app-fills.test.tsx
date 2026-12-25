/**
 * The app makes a conversation on its manager, opens it, and fills it from its own list. Nothing is there to write over: what it
 * gives is its word, even when each message has the id of one in the conversation just left.
 */
import { useState } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { registerAllComponents, type AparteConversation, type AparteMessage } from '@aparte/core';
import { AparteChat } from '../components/AparteChat';
import { said, slowBench } from './a-slow-store';
import { read } from './what-a-person-does';
import { noAct, putWhole, wait, type Bench } from './a-page-that-holds-the-list';

registerAllComponents();
beforeAll(noAct);
const undo: (() => void)[] = [];
afterEach(() => { cleanup(); for (const u of undo.splice(0)) u(); });

async function page(prepare: (w: Bench) => void = () => { /* as it is */ }) {
    const w = slowBench();
    putWhole(w, 'c1', 'one', 'ONE', 'more', 'MORE');
    prepare(w);
    await w.open();
    undo.push(() => w.client.stop());
    let held: AparteMessage[] = [], set!: (change: (l: AparteMessage[]) => AparteMessage[]) => void, go!: (id: string) => void;
    const App = () => {
        const [id, setId] = useState('c1');
        const [list, setList] = useState<AparteMessage[]>([]);
        held = list; set = setList; go = setId;
        return <AparteChat config={w.config} conversationId={id} messages={list} onMessagesChange={setList} />;
    };
    const { container } = render(<App />);
    await wait(60);
    /** What a "New conversation" button of the app does: it makes one, and opens it. */
    const begin = async (): Promise<string> => { const { id } = await w.manager.createNew('another'); go(id); await wait(60); expect(read(container)).toEqual([]); return id; };
    return { ...w, held: () => held, begin, shown: () => read(container), write: async (change: (l: AparteMessage[]) => AparteMessage[]) => { set(change); await wait(60); }, open: async (id: string) => { go(id); await wait(60); } };
}
/** The ids of a conversation, as the app's server gives them. */
const named = (w: Bench, id: string, ids: (i: number) => string): void => {
    const c = JSON.parse(w.disk.get(id)!) as AparteConversation;
    c.messages.forEach((m, i) => { m.id = ids(i); });
    c.tree!.messages.forEach((n, i) => { n.message.id = ids(i); n.parentId = i === 0 ? null : ids(i - 1); });
    c.tree!.headId = c.messages.at(-1)!.id;
    w.disk.set(id, JSON.stringify(c));
};

describe('a conversation the app has just made', () => {
    it('"Branch from here": the beginning of the other one is shown in it, and saved', async () => {
        const p = await page();
        const kept = p.held().slice(0, 2);
        const id = await p.begin();
        await p.write(() => kept);
        // A text is drawn a frame after its bubble.
        await vi.waitFor(() => expect(p.shown()).toEqual(['one', 'ONE']));
        const shown = p.shown();
        await p.open('c1');
        expect({ shown, disk: p.kept(id) }).toEqual({ shown: ['one', 'ONE'], disk: ['one', 'ONE'] });
    });
    it('the greeting every conversation of the app begins with', async () => {
        const greeting = { id: 'welcome', role: 'assistant', content: 'What can I do for you?', status: 'completed', timestamp: 1 } as AparteMessage;
        const p = await page((w) => named(w, 'c1', (i) => (i === 0 ? 'welcome' : `m${i}`)));
        await p.begin();
        await p.write(() => [greeting]);
        expect(p.shown()).toEqual(['What can I do for you?']);
    });
    it('its messages come from the app\'s server, which numbers them in each conversation', async () => {
        const p = await page((w) => named(w, 'c1', (i) => `m${i}`));
        await p.begin();
        await p.write(() => [{ id: 'm0', role: 'user', content: 'three', timestamp: 1 }, { id: 'm1', role: 'assistant', content: 'THREE', status: 'completed', timestamp: 2 }] as AparteMessage[]);
        expect(p.shown()).toEqual(['three', 'THREE']);
        void said;
    });
});
