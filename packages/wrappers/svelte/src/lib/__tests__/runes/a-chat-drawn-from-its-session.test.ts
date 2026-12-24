/** A chat drawn by hand from its session: a line for each message, and only the one that grows is drawn again. */
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, render } from '@testing-library/svelte';
import { createChatSession } from '@aparte/core';
import { sessionBench } from '../a-session-bench';
import SessionByHand from './SessionByHand.svelte';

afterEach(cleanup);

it('each line follows its message, the list says what the session does, and nothing listens once it is gone', async () => {
    const bench = sessionBench();
    const session = createChatSession({ config: bench.config });
    const drawn = { list: 0, lines: 0 };
    const { container, rerender, unmount } = render(SessionByHand, { props: { session, drawn } });
    const lines = (): string[] => [...container.querySelectorAll('p')].filter((p) => !p.closest('i')).map((p) => p.textContent!.trim());
    const pinned = (): string => container.querySelector('i')!.textContent!.trim();
    expect(container.querySelector('b')!.textContent).toBe('idle');

    const turn = session.send('hello');
    await vi.waitFor(() => expect(bench.replies).toHaveLength(1));
    bench.replies[0]!.say('one ');
    await vi.waitFor(() => expect(lines()).toEqual(['hello', 'one']));
    const { list } = drawn;
    bench.replies[0]!.say('two');
    await vi.waitFor(() => expect(lines()[1]).toBe('one two'));
    expect(drawn.list).toBe(list);
    expect(pinned()).toBe('hello');
    await rerender({ pinned: 1 });
    await vi.waitFor(() => expect(pinned()).toBe('one two'));

    unmount();
    const { lines: before } = drawn;
    bench.replies[0]!.say(' three');
    bench.replies[0]!.end();
    await turn;
    expect(drawn.lines).toBe(before);
});
