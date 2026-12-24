/**
 * A chat in a panel, and the same conversation full page, the panel kept in an `<Activity>` (a router does so between two pages). A
 * server's loop waits for a yes; the person gives it and enlarges the panel while a slow store writes it. The yes had not left: the
 * full page asks again, or the server has heard it. Never neither.
 */
import { Activity, useState } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { act, cleanup, render } from '@testing-library/react';
import { AparteClient, registerAllComponents, sessionOf } from '@aparte/core';
import { AparteChat } from '../components/AparteChat';
import { slowBench } from './a-slow-store';
import { composerOf, wait } from './what-a-person-does';

registerAllComponents();
const undo: (() => void)[] = [];
afterEach(() => { cleanup(); for (const u of undo.splice(0)) u(); vi.restoreAllMocks(); });

it.runIf(typeof Activity !== 'undefined')('the yes is heard, or asked again', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const w = slowBench(), told: unknown[] = [];
    w.put('c1', 'one', 'ONE');
    await w.manager.init();
    w.config.setConversationManager(w.manager as never);
    const streamRunner = async (run: { emitter: (e: object) => void; deferral?: { outcomes: unknown } }) => {
        const emit = run.emitter;
        emit({ type: 'run-start' });
        if (run.deferral) { told.push(run.deferral.outcomes); for (const e of [{ type: 'tool-resolved', toolCallId: 'p1', result: 'paid' }, { type: 'run-done' }]) emit(e); return undefined; }
        for (const e of [{ type: 'tool-start', toolCallId: 'p1', name: 'pay', input: {} }, { type: 'tool-awaiting-approval', toolCallId: 'p1', name: 'pay', input: {} }, { type: 'run-suspended', ticket: 'T', pending: [{ toolCallId: 'p1', name: 'pay', input: {}, reason: 'approval' }] }]) emit(e);
        return undefined;
    };
    const client = new AparteClient({ config: w.config, streamRunner: streamRunner as never });
    client.start();
    undo.push(() => client.stop());
    let go!: () => void;
    const App = () => {
        const [full, set] = useState(false);
        go = () => set(true);
        return <><Activity mode={full ? 'hidden' : 'visible'}><aside><AparteChat config={w.config} conversationId="c1" /></aside></Activity>{full && <main><AparteChat config={w.config} conversationId="c1" /></main>}</>;
    };
    const { container } = render(<App />);
    await wait();
    const chat = (at: string) => container.querySelector(`${at} .aparte-chat-container`)!;
    const asks = (at: string): string[] => sessionOf(chat(at))?.getSnapshot().waiting.map((x) => x.id) ?? [];
    composerOf(chat('aside')).setValue('buy');
    composerOf(chat('aside')).submit();
    await vi.waitFor(() => expect(asks('aside')).toEqual(['p1']));
    await wait();
    const answers = w.hold('save');
    await act(async () => { void sessionOf(chat('aside'))!.answer('p1', { action: 'accept' }); });
    await wait(20);
    act(() => go());
    await wait(60);
    answers();
    await wait(120);
    expect({ heard: told.length > 0, asked: asks('main') }).toEqual({ heard: false, asked: ['p1'] });
});
