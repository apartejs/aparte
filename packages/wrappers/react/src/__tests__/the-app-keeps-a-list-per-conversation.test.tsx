/**
 * An app that keeps a list per conversation, `lists[id] ?? []`, as most do. The guide's own lines beside it: `conversationId`
 * follows the clicks in the list, and the page follows the field to draw its Send button. The empty list it hands for a
 * conversation whose messages it was not given is no order to empty it.
 */
import { useEffect, useRef, useState } from 'react';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { registerAllComponents, type AparteChatImperativeApi, type AparteMessage } from '@aparte/core';
import { AparteChat } from '../components/AparteChat';
import { slowBench } from './a-slow-store';
import { composerOf, read } from './what-a-person-does';
import { noAct, pick, putWhole, send, wait, writesIn } from './a-page-that-holds-the-list';

registerAllComponents();
beforeAll(noAct);
const undo: (() => void)[] = [];
afterEach(() => { cleanup(); for (const u of undo.splice(0)) u(); });

/** `by`: what names the conversation a report is about, the id the app holds or the one the chat says. */
async function page(by: 'the app' | 'the chat', first: string | null, writes = 0) {
    const w = slowBench();
    putWhole(w, 'c1', 'one', 'ONE');
    putWhole(w, 'c2', 'two', 'TWO');
    if (writes) writesIn(w, writes);
    await w.open();
    undo.push(() => w.client.stop());
    const App = () => {
        const chat = useRef<AparteChatImperativeApi>(null);
        const [id, setId] = useState<string | null>(first);
        const [lists, setLists] = useState<Record<string, AparteMessage[]>>({});
        const [canSend, setCanSend] = useState(false);
        useEffect(() => {
            const follow = (e: Event): void => setId((e as CustomEvent<{ id: string | null }>).detail.id);
            window.addEventListener('aparte-conversation-select', follow);
            return () => window.removeEventListener('aparte-conversation-select', follow);
        }, []);
        return <><AparteChat ref={chat} config={w.config} conversationId={id} messages={lists[id ?? ''] ?? []}
            onMessagesChange={(m) => { const about = by === 'the app' ? id : chat.current!.getConversationId(); setLists((all) => ({ ...all, [about ?? '']: m })); }}
            onConversationCreated={(made) => { setLists((all) => ({ ...all, [made]: all[made] ?? all[''] ?? [], '': [] })); setId(made); }}
            onComposerChange={({ state }) => setCanSend(state.value.trim() !== '')} /><button disabled={!canSend}>Send</button></>;
    };
    const { container } = render(<App />);
    await wait(60);
    return { ...w, container };
}

describe('another conversation is clicked, and a letter is typed', () => {
    it.each(['the app', 'the chat'] as const)('its messages stay on the screen and on the disk (the lists are named by %s)', async (by) => {
        const p = await page(by, 'c1');
        await pick('c2');
        await wait(60);
        const opened = read(p.container);
        composerOf(p.container).setValue('h');
        await wait(60);
        const typed = read(p.container);
        await pick('c1');
        await wait(60);
        expect({ opened, typed, c2: p.kept('c2') }).toEqual({ opened: ['two', 'TWO'], typed: ['two', 'TWO'], c2: ['two', 'TWO'] });
    });
});

// In 5 ms the store has answered before the page's own render: the empty list of that render is from before the app knew.
describe.each([5, 40])('the first question of a page, on a store that writes in %i ms', (writes) => {
    it.each(['the app', 'the chat'] as const)('it stays, and so does its reply (the lists are named by %s)', async (by) => {
        const p = await page(by, null, writes);
        const reply = await send(p, p.container, 'q1');
        await wait(20);
        const asked = read(p.container)[0];
        reply.say('r1');
        reply.end();
        await wait(200);
        const shown = read(p.container);
        await pick(null);
        await wait(200);
        const made = [...p.disk.keys()].find((id) => id !== 'c1' && id !== 'c2')!;
        expect({ asked, shown, disk: p.kept(made) }).toEqual({ asked: 'q1', shown: ['q1', 'r1'], disk: ['q1', 'r1'] });
    });
});
