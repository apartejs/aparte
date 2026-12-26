/** A parent that makes its list again at each render says nothing new of what the chat is doing. The same rule as core's host. */
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, render } from '@testing-library/svelte';
import { flushSync, tick } from 'svelte';
import { registerAllComponents, type AparteChatImperativeApi } from '@aparte/core';
import CopyingHost from './CopyingHost.svelte';
import ControlledHost from './ControlledHost.svelte';
import type { AparteMessage } from '../../types.js';

registerAllComponents();
afterEach(() => cleanup());

it('the question just sent stays, and the reply loses no word', async () => {
    const { component, container } = render(CopyingHost);
    const host = component as unknown as { api(): AparteChatImperativeApi; render(): void };
    const again = async (): Promise<void> => { host.render(); flushSync(); await tick(); await new Promise((r) => { setTimeout(r, 5); }); };
    const chat = host.api();
    const composer = container.querySelector('aparte-composer') as HTMLElement & { setValue(v: string): void; submit(): void };
    composer.setValue('q');
    composer.submit();
    await again();
    expect(chat.getMessages().map((m) => m.content)).toEqual(['q']);
    chat.appendMessage({ id: 'r', role: 'assistant', content: '', timestamp: 2, status: 'streaming' });
    chat.addSegment({ id: 's', type: 'text', content: 'one ' });
    await again();
    chat.appendToSegment('s', 'two');
    await again();
    await again();
    // The list hears of a chunk at the next frame.
    await vi.waitFor(() => expect(chat.getMessages().map((m) => (m.segments ?? []).map((s) => (s as { content?: string }).content).join('') || m.content)).toEqual(['q', 'one two']));
});

it.each([['a clear', 0], ['an undo', 2]])('a parent that takes its list back during a reply is obeyed: %s', async (_what, keeps) => {
    const { component } = render(ControlledHost);
    const host = component as unknown as { api(): AparteChatImperativeApi; write(next: AparteMessage[]): void };
    const settle = async (): Promise<void> => { flushSync(); await tick(); await new Promise((r) => { setTimeout(r, 5); }); };
    const before = (): AparteMessage[] => [{ id: 'u1', role: 'user', content: 'q1', timestamp: 1 }, { id: 'a1', role: 'assistant', content: 'r1', timestamp: 2, status: 'completed' }];
    host.write(before());
    await settle();
    const chat = host.api();
    chat.appendMessage({ id: 'u', role: 'user', content: 'q', timestamp: 3 });
    chat.appendMessage({ id: 'r', role: 'assistant', content: '', timestamp: 4, status: 'streaming' });
    chat.addSegment({ id: 's', type: 'text', content: 'one' });
    await settle();
    host.write(before().slice(0, keeps));
    await settle();
    expect(chat.getMessages().map((m) => m.id)).toEqual(['u1', 'a1'].slice(0, keeps));
});
