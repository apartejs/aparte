/** A session in the Svelte 5 chat, then in the Svelte 4 one: see the story each plays. */
import { afterEach, it } from 'vitest';
import { cleanup, render } from '@testing-library/svelte';
import { tick } from 'svelte';
import { registerAllComponents, type AparteChatSession, type AparteMessage } from '@aparte/core';
import SessionHost from './SessionHost.svelte';
import SessionHost4 from '../SessionHost.svelte';
import { aListTheParentHolds, aSessionTheAppKeeps, aSessionTheComponentMakes, type SessionPage, type View } from '../a-session-in-the-wrapper';

registerAllComponents();
afterEach(cleanup);

const open = (Host: typeof SessionHost) => async (first: View): Promise<SessionPage> => {
    let made!: AparteChatSession;
    const { container, component, unmount } = render(Host as never, { props: { first, hold: (s: AparteChatSession) => { made = s; } } as never });
    const host = component as unknown as { show(v: View): void; setList(f: (l: AparteMessage[]) => AparteMessage[]): void };
    await tick();
    return {
        root: container,
        show: (next) => { host.show(next); return tick(); },
        setList: (change) => { host.setList(change); return tick(); },
        made: () => made,
        unmount,
    };
};

it('one the app keeps goes on unseen, and another takes its place', () => aSessionTheAppKeeps(open(SessionHost)));
it('a list the parent holds stays an order', () => aListTheParentHolds(open(SessionHost)));
it('one the component makes is closed with it', () => aSessionTheComponentMakes(open(SessionHost)));
it('Svelte 4: one the app keeps goes on unseen, and another takes its place', () => aSessionTheAppKeeps(open(SessionHost4 as never)));
it('Svelte 4: a list the parent holds stays an order', () => aListTheParentHolds(open(SessionHost4 as never)));
