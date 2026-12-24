/**
 * A page transition (AnimatePresence, a View Transition of a router): the full page is drawn while the panel is still there, and the
 * panel goes a moment later. The reply was being written: the words already received are on the full page.
 */
import { useState } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { act, cleanup, render } from '@testing-library/react';
import { registerAllComponents } from '@aparte/core';
import { AparteChat } from '../components/AparteChat';
import { useAparteClient } from '../hooks/useAparteClient';
import { slowBench } from './a-slow-store';
import { read, send, wait } from './what-a-person-does';

registerAllComponents();
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

it.each([['in the same render', 0], ['100 ms later', 100]])('the panel goes %s: what was received is read on the full page', async (_when, both) => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const w = slowBench();
    await w.manager.init();
    w.config.setConversationManager(w.manager as never);
    let set!: (panel: boolean, full: boolean) => void;
    const Panel = ({ onId }: { onId(id: string): void }) => <AparteChat id="panel" config={w.config} onConversationCreated={onId} />;
    const App = () => {
        useAparteClient({ config: w.config });
        const [on, setOn] = useState({ panel: true, full: false }), [id, setId] = useState<string | null>(null);
        set = (panel, full) => setOn({ panel, full });
        return <>{on.panel ? <Panel onId={setId} /> : null}{on.full ? <AparteChat id="full" config={w.config} conversationId={id} /> : null}</>;
    };
    const { container } = render(<App />);
    await wait();
    const reply = await send(w, container.querySelector('#panel')!, 'tell me');
    await act(async () => { reply.say('one two '); });
    await wait(60);
    if (both) { act(() => set(true, true)); await wait(both); await act(async () => { reply.say('three '); }); await wait(20); }
    act(() => set(false, true));
    await wait(200);
    const said = both ? 'one two three' : 'one two';
    const shown = read(container.querySelector('#full')!).map((t) => t.trim());
    // The person goes on from there.
    const next = await send(w, container.querySelector('#full')!, 'and then?');
    await act(async () => { next.say('four'); next.end(); });
    await wait(60);
    const asked = w.requests.at(-1)!.messages.map((m) => String(m.content).trim());
    const id = w.manager.conversations[0]!.id;
    act(() => set(false, false));
    await wait(60);
    act(() => set(false, true));
    await wait(100);
    const later = read(container.querySelector('#full')!).map((t) => t.trim());
    void id;
    expect({ shown, asked, later }).toEqual({ shown: ['tell me', said], asked: ['tell me', said, 'and then?'], later: ['tell me', said, 'and then?', 'four'] });
});
