/** The gestures of `gestures-of-a-parent.ts`, in Svelte 5. */
import { afterEach, it } from 'vitest';
import { cleanup, render } from '@testing-library/svelte';
import { tick } from 'svelte';
import { registerAllComponents, type AparteMessage } from '@aparte/core';
import Host from './GesturesHost.svelte';
import { aLateCopyOfTheOneLeft, theOpenOneClickedAgain, twoCuts, type Given, type Open } from './gestures-of-a-parent';

registerAllComponents();
afterEach(cleanup);
const open: Open = async (first) => {
    const { container, component, unmount } = render(Host as never, { props: { first } as never });
    await tick();
    const host = component as unknown as { give(next: Partial<Given>): void; held(): AparteMessage[] };
    return { root: container, give: (next) => { host.give(next); return tick(); }, held: () => host.held(), close: unmount };
};
it('a late copy of the conversation left (read at once)', () => aLateCopyOfTheOneLeft(open, false));
it('a late copy of the conversation left (its messages read as it opens)', () => aLateCopyOfTheOneLeft(open, true));
it('the open conversation clicked again keeps what is being typed', () => theOpenOneClickedAgain(open));
it('two replies cut, one after the other, are both marked in the list of the parent', () => twoCuts(open));
