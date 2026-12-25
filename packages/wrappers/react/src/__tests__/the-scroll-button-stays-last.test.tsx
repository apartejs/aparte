/**
 * The button that scrolls down is drawn by a component of the app, in a place core keeps after
 * the messages React draws. It stays the last child and the same one while they come and go, and
 * nothing of it is left once the chat has gone. The three other wrappers have the same suite.
 */
import React, { StrictMode } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, cleanup, render } from '@testing-library/react';
import { aparteGlobalConfig, type AparteMessage } from '@aparte/core';
import { mountedRoles } from '@aparte/core/kit';
import { AparteChat } from '../index';
import { defineKit, type KitProps } from '../kit';

const Button = (props: KitProps<'button'>) => <button data-aparte-part="root" data-kit="button" disabled={props.disabled} onClick={() => props.onAct()}>{props.label}</button>;
const thread = (n: number): AparteMessage[] => Array.from({ length: n }, (_, i) => ({ id: `m${i}`, role: i % 2 ? 'assistant' : 'user', content: `Message ${i}`, timestamp: i }));
const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 20)); });
const viewport = () => document.querySelector('aparte-chat-viewport')!;

const complaints: unknown[] = [];
beforeEach(() => {
    complaints.length = 0;
    for (const say of ['error', 'warn'] as const) vi.spyOn(console, say).mockImplementation((...args) => { complaints.push(args); });
    aparteGlobalConfig.setKit(defineKit({ contract: 1, name: 'react', roles: { button: Button } }));
});
afterEach(async () => {
    cleanup();
    await settle();
    aparteGlobalConfig.setKit(null);
    vi.restoreAllMocks();
});

it('stays last, and the same, while the messages come and go; gone five times, it leaves nothing', { timeout: 30_000 }, async () => {
    const Page = ({ messages }: { messages: AparteMessage[] }) => <StrictMode><AparteChat messages={messages} /></StrictMode>;
    for (let round = 0; round < 5; round++) {
        const page = render(<Page messages={thread(30)} />);
        await settle();
        const place = viewport().lastElementChild!;
        const drawn = place.querySelector('[data-kit]');
        expect(place.className).toContain('aparte-scroll-btn');
        expect(drawn?.textContent).toBe('Scroll to bottom');
        for (const count of [50, 0, 30]) {
            page.rerender(<Page messages={thread(count)} />);
            await settle();
            expect(viewport().querySelectorAll(':scope > aparte-chat-bubble')).toHaveLength(count);
            expect(viewport().lastElementChild).toBe(place);
            expect(place.querySelector('[data-kit]')).toBe(drawn);
        }
        page.unmount();
        await act(async () => { await new Promise((r) => setTimeout(r, 150)); });
        expect(mountedRoles().stray).toEqual([]);
    }
    expect(complaints).toEqual([]);
});
