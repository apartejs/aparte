/** A chat and its props in the Svelte 5 chat, then in the Svelte 4 one: see the story each plays. */
import { afterEach, it } from 'vitest';
import { cleanup, render } from '@testing-library/svelte';
import { tick } from 'svelte';
import { registerAllComponents } from '@aparte/core';
import PropsHost from './PropsHost.svelte';
import PropsHost4 from '../PropsHost.svelte';
import {
    aChatThatLeftAsksNothing, anotherWorkspace, nothingWrongIsSaid, theParentsListOutlivesTheChat, theSessionGoesAndAConversationOpens,
    type ChatProps, type ChatsPage,
} from '../a-chat-and-its-props';

registerAllComponents();
afterEach(cleanup);

const openIn = (Host: typeof PropsHost) => async (first: ChatProps[]): Promise<ChatsPage> => {
    const told: ChatsPage['told'] = new Map();
    const { container, component, unmount } = render(Host as never, { props: { first, told } as never });
    await tick();
    return { root: container, told, show: (chats) => { (component as unknown as { show(c: ChatProps[]): void }).show(chats); return tick(); }, unmount };
};

for (const [name, open, makes] of [['Svelte 5', openIn(PropsHost), true], ['Svelte 4', openIn(PropsHost4 as never), false]] as const) {
    it(`${name}: the session goes: the conversation given with it, or all along, opens`, () => theSessionGoesAndAConversationOpens(open));
    it(`${name}: another config and one of its conversations: it is shown`, () => anotherWorkspace(open, false));
    it(`${name}: the same during a reply`, () => anotherWorkspace(open, true));
    it(`${name}: the list its parent keeps says all that the chat did`, () => theParentsListOutlivesTheChat(open, makes));
    it(`${name}: a chat with its own config leaves no question behind`, () => aChatThatLeftAsksNothing(open));
    it(`${name}: nothing wrong is said of props that change together`, () => nothingWrongIsSaid(open));
}
