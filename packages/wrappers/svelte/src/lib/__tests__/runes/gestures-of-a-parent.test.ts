/** The gestures of `gestures-of-a-parent.ts`, in Svelte 5. */
import { afterEach, it } from 'vitest';
import { cleanup, render } from '@testing-library/svelte';
import { tick } from 'svelte';
import { registerAllComponents, type AparteMessage } from '@aparte/core';
import Host from './GesturesHost.svelte';
import { aCopyDuringTheNextReply, aLateCopyOfTheOneLeft, aListBuiltAtEachRender, aNewChatWhileOneIsRead, aNoticeAfterALateCopy, anotherListBeforeTheReply, oneListEach, theOpenOneClickedAgain, twoCuts, type Given, type Open } from './gestures-of-a-parent';

registerAllComponents();
afterEach(cleanup);
const open: Open = async (first) => {
    const { container, component, unmount } = render(Host as never, { props: { first } as never });
    await tick();
    const host = component as unknown as { give(next: Partial<Given>): void; held(): AparteMessage[]; write(change: (list: AparteMessage[]) => AparteMessage[]): void };
    return { root: container, give: (next) => { host.give(next); return tick(); }, held: () => host.held(), write: (change) => { host.write(change); return tick(); }, close: unmount };
};
it('a late copy of the conversation left (read at once)', () => aLateCopyOfTheOneLeft(open, false));
it('a late copy of the conversation left (its messages read as it opens)', () => aLateCopyOfTheOneLeft(open, true));
it('the open conversation clicked again keeps what is being typed', () => theOpenOneClickedAgain(open));
it('two replies cut, one after the other, are both marked in the list of the parent', () => twoCuts(open));
it('a list built at each render keeps a question asked meanwhile, and its reply', () => aListBuiltAtEachRender(open));
it('a new chat asked for while another conversation is read is empty for its parent too', () => aNewChatWhileOneIsRead(open));
it('a list per conversation, empty for the one just opened, does not empty it', () => oneListEach(open));
it('what the app adds after a late copy goes in the conversation on the screen', () => aNoticeAfterALateCopy(open));
it('another list is given before the reply begins: the question is not in it', () => anotherListBeforeTheReply(open));
it('a copy that comes back during the next reply takes nothing of it out', () => aCopyDuringTheNextReply(open));
