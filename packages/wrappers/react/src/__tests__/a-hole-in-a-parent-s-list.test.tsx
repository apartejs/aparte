// @vitest-environment jsdom
/** The same hole in a list the PARENT holds (it reads its own server). */
import { Component, type ReactNode, useState } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { act, cleanup, render } from '@testing-library/react';
import { registerAllComponents, type AparteMessage } from '@aparte/core';
import { AparteChat } from '../components/AparteChat';
import { slowBench } from './a-slow-store';
import { send, wait } from './what-a-person-does';

registerAllComponents();
afterEach(() => { cleanup(); vi.restoreAllMocks(); });
class Root extends Component<{ children: ReactNode }, { gone: boolean }> {
    override state = { gone: false };
    static getDerivedStateFromError() { return { gone: true }; }
    override render() { return this.state.gone ? <p>something went wrong</p> : this.props.children; }
}
it('the app stays, and the chat answers', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const w = slowBench();
    w.client.start();
    const first = [
        { id: 'u1', role: 'user', content: 'one', timestamp: 1 },
        { id: 'a1', role: 'assistant', content: '', timestamp: 2, status: 'completed', segments: [null, { id: 's', type: 'text', content: 'kept words' }] },
        { id: 'u2', role: 'user', content: 'two', timestamp: 3 },
        { id: 'a2', role: 'assistant', content: 'the last', timestamp: 4, status: 'completed' },
    ] as unknown as AparteMessage[];
    const App = () => { const [list, set] = useState(first); return <><h1>My app</h1><AparteChat config={w.config} messages={list} onMessagesChange={set} /></>; };
    const { container } = render(<Root><App /></Root>);
    await wait();
    const result = { app: container.textContent!.includes('My app'), last: container.textContent!.includes('the last'), answered: false };
    if (result.app) try { const r = await send(w, container, 'I go on'); act(() => { r.say('fine'); r.end(); }); await wait(60); result.answered = container.textContent!.includes('fine'); } catch { /* never asked */ }
    w.client.stop();
    expect(result).toEqual({ app: true, last: true, answered: true });
});
