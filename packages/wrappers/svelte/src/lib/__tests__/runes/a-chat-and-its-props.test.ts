/** A chat and its props: see the story each plays. */
import { afterEach, it } from 'vitest';
import { cleanup, render } from '@testing-library/svelte';
import { tick } from 'svelte';
import { registerAllComponents } from '@aparte/core';
import PropsHost from './PropsHost.svelte';
import {
    aChatThatLeftAsksNothing, anotherWorkspace, nothingWrongIsSaid, theParentsListOutlivesTheChat, theSessionGoesAndAConversationOpens,
    type ChatProps, type ChatsPage,
} from '../a-chat-and-its-props';

registerAllComponents();
afterEach(cleanup);

const open = async (first: ChatProps[]): Promise<ChatsPage> => {
    const told: ChatsPage['told'] = new Map();
    const { container, component, unmount } = render(PropsHost, { props: { first, told } as never });
    await tick();
    return { root: container, told, show: (chats) => { (component as unknown as { show(c: ChatProps[]): void }).show(chats); return tick(); }, unmount };
};

it('the session goes: the conversation given with it, or all along, opens', () => theSessionGoesAndAConversationOpens(open));
it('another config and one of its conversations: it is shown', () => anotherWorkspace(open, false));
it('the same during a reply', () => anotherWorkspace(open, true));
it('the list its parent keeps says all that the chat did', () => theParentsListOutlivesTheChat(open));
it('a chat with its own config leaves no question behind', () => aChatThatLeftAsksNothing(open));
it('nothing wrong is said of props that change together', () => nothingWrongIsSaid(open));
