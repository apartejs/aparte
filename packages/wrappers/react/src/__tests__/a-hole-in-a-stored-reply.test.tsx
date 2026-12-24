// @vitest-environment jsdom
/**
 * A stored reply whose list of parts has a hole (`null`), or came back as an object (PHP writes a list with a gap so). It costs
 * that part, and nothing else of the page.
 */
import { Component, type ReactNode } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, render, act } from '@testing-library/react';
import { registerAllComponents } from '@aparte/core';
import { AparteChat } from '../components/AparteChat';
import { slowBench } from './a-slow-store';
import { pick, send, wait } from './what-a-person-does';

registerAllComponents();
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

const part = { id: 's', type: 'text', content: 'kept words' };
for (const [what, segments] of [['a hole in its parts', [null, part]], ['its parts as an object', { 0: part, 2: { ...part, id: 's2', content: 'more' } }]] as const) {
    it(`${what}: the app stays, the rest of the conversation is there, and it goes on`, async () => {
        const said = vi.spyOn(console, 'error').mockImplementation(() => {});
        vi.spyOn(console, 'warn').mockImplementation(() => {});
        const w = slowBench();
        const messages = [
            { id: 'u1', role: 'user', content: 'one', timestamp: 1 },
            { id: 'a1', role: 'assistant', content: '', timestamp: 2, status: 'completed', segments },
            { id: 'u2', role: 'user', content: 'two', timestamp: 3 },
            { id: 'a2', role: 'assistant', content: '', timestamp: 4, status: 'completed', segments: [{ id: 'z', type: 'text', content: 'the last' }] },
        ];
        w.disk.set('c1', JSON.stringify({ id: 'c1', title: 'c1', createdAt: 1, updatedAt: 1, messages }));
        await w.open();
        let caught = '';
        /** The app's own error boundary at its root: what it catches took the whole page away. */
        class Root extends Component<{ children: ReactNode }, { gone: boolean }> {
            override state = { gone: false };
            static getDerivedStateFromError() { return { gone: true }; }
            override componentDidCatch(e: Error) { caught = String(e); }
            override render() { return this.state.gone ? <p>something went wrong</p> : this.props.children; }
        }
        const { container } = render(<Root><h1>My app</h1><AparteChat config={w.config} /></Root>);
        await wait();
        await pick('c1');
        await wait();
        const page = container.textContent ?? '';
        const result = { app: page.includes('My app'), last: page.includes('the last'), caught, answered: false, saved: false };
        if (result.app) {
            try { const r = await send(w, container, 'I go on'); act(() => { r.say('fine'); r.end(); }); await wait(60); result.answered = container.textContent!.includes('fine'); } catch { /* never asked */ }
            result.saved = w.disk.get('c1')!.includes('I go on');
        }
        w.client.stop();
        expect(result).toEqual({ app: true, last: true, caught: '', answered: true, saved: true });
        void said;
    });
}
