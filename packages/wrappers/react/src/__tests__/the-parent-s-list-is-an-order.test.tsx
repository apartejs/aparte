/** A parent that holds the messages decides what the conversation is: what it takes out is out. */
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup } from '@testing-library/react';
import type { AparteMessage } from '@aparte/core';
import { parentHoldsTheList } from './a-parent-that-holds-the-list';

let chat: ReturnType<typeof parentHoldsTheList>;
afterEach(() => { chat.stop(); cleanup(); });

const CUTS: [string, (m: AparteMessage[]) => AparteMessage[], string[]][] = [
    ['the first message', (m) => m.slice(1), ['r1', 'q2', 'r2']],
    ['a pair in the middle', (m) => [m[0]!, m[3]!], ['q1', 'r2']],
    ['the last pair', (m) => m.slice(0, 2), ['q1', 'r1']],
    ['all but the last two', (m) => m.slice(-2), ['q2', 'r2']],
    ['everything', () => [], []],
];

it.each(CUTS)('the parent takes out %s: it is not listed, drawn or sent again', async (_what, cut, left) => {
    chat = parentHoldsTheList();
    await chat.exchange('q1', 'r1');
    await chat.exchange('q2', 'r2');
    await chat.write(cut);
    await vi.waitFor(() => expect(chat.shown()).toEqual(left));
    await chat.exchange('q3', 'r3');
    expect(chat.held()).toEqual([...left, 'q3', 'r3']);
    await vi.waitFor(() => expect(chat.shown()).toEqual([...left, 'q3', 'r3']));
    expect(chat.requests.at(-1)).toEqual([...left, 'q3']);
});

it('an older list put back is the conversation again', async () => {
    chat = parentHoldsTheList();
    await chat.exchange('q1', 'r1');
    const before = chat.parent.messages;
    await chat.exchange('q2', 'r2');
    await chat.write(() => before);
    await chat.exchange('q3', 'r3');
    expect(chat.held()).toEqual(['q1', 'r1', 'q3', 'r3']);
    expect(chat.requests.at(-1)).toEqual(['q1', 'r1', 'q3']);
});

it('the versions of a reply outlive the question taken out above it', async () => {
    chat = parentHoldsTheList();
    await chat.exchange('q1', 'r1');
    await chat.retry('r1 again');
    await vi.waitFor(() => expect(chat.picker()).toBe('2/2'));
    await chat.write((m) => m.slice(1));
    await vi.waitFor(() => expect(chat.shown()).toEqual(['r1 again']));
    expect(chat.picker()).toBe('2/2');
});
