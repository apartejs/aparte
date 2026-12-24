/** A session shown by `<AparteChat session>`, made by the component that shows it or kept by the app. */
import * as React from 'react';
import { StrictMode, useState, type ComponentType, type ReactNode } from 'react';
import { act, cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createChatSession, sessionOf, type AparteChatSession, type AparteMessage } from '@aparte/core';
import { AparteChat } from '../components/AparteChat';
import { useChatMessage, useChatSession, useSessionSnapshot } from '../hooks/useChatSession';
import { said, sessionBench } from './a-session-bench';

/** React 19.2's; none in 18. */
const Activity = (React as unknown as { Activity?: ComponentType<{ mode: 'visible' | 'hidden'; children: ReactNode }> }).Activity;

afterEach(() => { cleanup(); vi.restoreAllMocks(); });
const settle = (ms = 20) => act(() => new Promise<void>((r) => { setTimeout(r, ms); }));
const until = (check: () => void) => vi.waitFor(async () => { await settle(5); check(); }, { timeout: 5000 });
const shown = (root: ParentNode) => [...root.querySelectorAll('aparte-chat-bubble')].map((b) => ['.aparte-segments', '.aparte-content'].map((part) => b.querySelector(part)?.textContent ?? '').join('').trim());
type Composer = HTMLElement & { setValue(v: string): void; submit(): void };
const type = async (root: ParentNode, text: string) => {
    await until(() => expect(root.querySelector<Composer>('aparte-composer')?.submit).toBeTruthy());
    await act(async () => { const c = root.querySelector<Composer>('aparte-composer')!; c.setValue(text); c.submit(); });
};

describe('a session the component makes', () => {
    function Chat({ bench, id, hold }: { bench: ReturnType<typeof sessionBench>; id?: string; hold: (s: AparteChatSession) => void }) {
        const session = useChatSession({ config: bench.config, conversation: { manager: bench.manager, ...(id ? { id } : {}) } });
        hold(session);
        return <AparteChat session={session} />;
    }

    it('unmounted, it is closed: the reply is cut, and what came is on the disk', async () => {
        const bench = sessionBench();
        let session!: AparteChatSession;
        const ui = render(<StrictMode><Chat bench={bench} hold={(s) => { session = s; }} /></StrictMode>);
        await settle();
        expect(session.disposed).toBe(false);
        await type(ui.container, 'hello');
        await until(() => expect(bench.replies).toHaveLength(1));
        bench.replies[0]!.say('half');
        await until(() => expect(shown(ui.container).at(-1)).toContain('half'));
        const id = session.getSnapshot().conversationId!;
        ui.unmount();
        await until(() => expect(session.disposed).toBe(true));
        expect(bench.replies[0]!.cut).toBe(true);
        await until(() => expect(bench.kept(id)).toEqual(['hello', 'half']));
        expect(bench.last(id)).toMatchObject({ interrupted: 'page' });
    });

    it('another key opens another conversation, and the first is whole on the disk', async () => {
        const bench = sessionBench();
        await bench.manager.init();
        const { id: other } = await bench.manager.createNew('other');
        await bench.manager.addMessage(other, { id: 'o', role: 'user', content: 'before', timestamp: 1 });
        let session!: AparteChatSession, open!: (id: string) => void;
        const App = () => { const [id, set] = useState<string>(); open = set; return <Chat key={id ?? 'new'} bench={bench} {...(id ? { id } : {})} hold={(s) => { session = s; }} />; };
        const ui = render(<StrictMode><App /></StrictMode>);
        await settle();
        await type(ui.container, 'first');
        await until(() => expect(bench.replies).toHaveLength(1));
        bench.replies[0]!.say('whole');
        bench.replies[0]!.end();
        await until(() => expect(session.getSnapshot().status).toBe('idle'));
        const first = session.getSnapshot().conversationId!;
        act(() => open(other));
        await until(() => expect(shown(ui.container)).toEqual(['before']));
        expect(bench.kept(first)).toEqual(['first', 'whole']);
    });

    it.skipIf(!Activity).each([['kept', true], ['kept nowhere', false]] as const)('hidden by an <Activity> and shown again, its thread and its draft are there: %s', async (_what, saved) => {
        const bench = sessionBench();
        await bench.manager.init();
        let session!: AparteChatSession, show!: (on: boolean) => void;
        const Own = () => { session = useChatSession({ config: bench.config, ...(saved ? { conversation: { manager: bench.manager } } : {}) }); return <AparteChat session={session} />; };
        const Hidden = Activity!;
        const App = () => { const [on, set] = useState(true); show = set; return <Hidden mode={on ? 'visible' : 'hidden'}><Own /></Hidden>; };
        const ui = render(<App />);
        await type(ui.container, 'hello');
        await until(() => expect(bench.replies).toHaveLength(1));
        bench.replies[0]!.say('whole');
        bench.replies[0]!.end();
        await until(() => expect(session.getSnapshot().status).toBe('idle'));
        act(() => ui.container.querySelector<Composer>('aparte-composer')!.setValue('not sent yet'));
        const before = session;
        act(() => show(false));
        await until(() => expect(before.disposed).toBe(true));
        act(() => show(true));
        await until(() => expect(shown(ui.container)).toEqual(['hello', 'whole']));
        expect(session).not.toBe(before);
        await until(() => expect(ui.container.querySelector<HTMLElement & { value: string }>('aparte-composer')!.value).toBe('not sent yet'));
    });

    it('a view of your own draws nothing again while a text arrives, but the message that grows', async () => {
        const bench = sessionBench();
        let session!: AparteChatSession, lists = 0, lines = 0;
        const Line = ({ id }: { id: string }) => { lines++; return <p>{said(useChatMessage(session, id))}</p>; };
        const List = () => { session = useChatSession({ config: bench.config }); const { messageIds, status } = useSessionSnapshot(session); lists++; return <div><b>{status}</b>{messageIds.map((id) => <Line key={id} id={id} />)}</div>; };
        const ui = render(<List />);
        await settle();
        void session.send('go');
        await until(() => expect(bench.replies).toHaveLength(1));
        bench.replies[0]!.say('.');
        await settle();
        const before = lists, drawn = lines;
        for (let i = 0; i < 100; i++) bench.replies[0]!.say('x');
        await until(() => expect(ui.container.textContent).toContain('x'.repeat(100)));
        expect(lists - before).toBeLessThanOrEqual(2);
        expect(lines).toBeGreaterThan(drawn);
        bench.replies[0]!.end();
        await until(() => expect(ui.container.querySelector('b')!.textContent).toBe('idle'));
    });
});

describe('a session the app keeps', () => {
    it('goes on while the chat is unmounted, and comes back with its end; another one takes its place', async () => {
        const [one, two] = [sessionBench(), sessionBench()];
        const mine = createChatSession({ config: one.config }), other = createChatSession({ config: two.config });
        let show!: (s: AparteChatSession | null) => void;
        const App = () => { const [s, set] = useState<AparteChatSession | null>(mine); show = set; return s ? <AparteChat session={s} /> : null; };
        const ui = render(<StrictMode><App /></StrictMode>);
        await until(() => expect(sessionOf(ui.container.querySelector('[data-aparte-chat]'))).toBe(mine));
        await type(ui.container, 'hello');
        await until(() => expect(one.replies).toHaveLength(1));
        one.replies[0]!.say('begun ');
        await until(() => expect(shown(ui.container).at(-1)).toContain('begun'));
        act(() => show(null));
        await settle();
        expect(one.replies[0]!.cut).toBe(false);
        one.replies[0]!.say('and ended');
        one.replies[0]!.end();
        await settle();
        act(() => show(mine));
        await until(() => expect(shown(ui.container)).toEqual(['hello', 'begun and ended']));
        act(() => show(other));
        await until(() => expect(shown(ui.container)).toEqual([]));
        await type(ui.container, 'elsewhere');
        await until(() => expect(two.requests).toHaveLength(1));
        expect(mine.getMessages()).toHaveLength(2);
        act(() => show(mine));
        await until(() => expect(shown(ui.container)).toEqual(['hello', 'begun and ended']));
    });

    it('a list the parent holds stays an order: a message taken out is out of the request too', async () => {
        const bench = sessionBench();
        const session = createChatSession({ config: bench.config });
        let set!: (f: (m: AparteMessage[]) => AparteMessage[]) => void;
        const App = () => { const [messages, put] = useState<AparteMessage[]>([]); set = put; return <AparteChat session={session} messages={messages} onMessagesChange={put} />; };
        const ui = render(<App />);
        await settle();
        await type(ui.container, 'one');
        await until(() => expect(bench.replies).toHaveLength(1));
        bench.replies[0]!.say('A');
        bench.replies[0]!.end();
        await until(() => expect(session.getSnapshot().status).toBe('idle'));
        act(() => set((m) => m.slice(0, 1)));
        await until(() => expect(shown(ui.container)).toEqual(['one']));
        await type(ui.container, 'two');
        await until(() => expect(bench.requests).toHaveLength(2));
        expect(bench.requests[1]!.messages.map((m) => m.content)).toEqual(['one\n\ntwo']);
        bench.replies[1]!.end();
    });

    it('says that a conversation id and a first list beside it are not read', async () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        const session = createChatSession({ config: sessionBench().config });
        const ui = render(<AparteChat session={session} conversationId="c1" messages={[{ id: 'a', role: 'user', content: 'mine', timestamp: 1 }]} />);
        await until(() => expect(warn.mock.calls.flat().join(' ')).toContain('does not read what is given beside it: conversationId, messages'));
        expect(shown(ui.container)).toEqual([]);
    });
});
