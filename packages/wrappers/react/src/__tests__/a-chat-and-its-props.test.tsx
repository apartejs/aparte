/** A chat and its props in React: see the story each plays. */
import { afterEach, it } from 'vitest';
import { act, cleanup, render } from '@testing-library/react';
import { registerAllComponents, type AparteMessage } from '@aparte/core';
import { AparteChat } from '../components/AparteChat';
import { useChatSession } from '../hooks/useChatSession';
import {
    aChatThatLeftAsksNothing, anotherWorkspace, nothingWrongIsSaid, theParentsListOutlivesTheChat, theSessionGoesAndAConversationOpens,
    type ChatProps, type ChatsPage,
} from './a-chat-and-its-props';

registerAllComponents();
afterEach(cleanup);

async function open(first: ChatProps[]): Promise<ChatsPage> {
    const told: ChatsPage['told'] = new Map();
    const One = ({ chat }: { chat: ChatProps }) => (
        <AparteChat id={`chat-${chat.key}`} session={chat.session} conversationId={chat.conversationId ?? null} config={chat.config}
            onMessagesChange={(list: AparteMessage[]) => { told.set(chat.key, [...(told.get(chat.key) ?? []), list]); }} />
    );
    const Own = ({ chat }: { chat: ChatProps }) => <One chat={{ ...chat, session: useChatSession({ config: chat.makes! }) }} />;
    const App = ({ chats }: { chats: ChatProps[] }) => <>{chats.map((c) => (c.makes ? <Own key={c.key} chat={c} /> : <One key={c.key} chat={c} />))}</>;
    const page = render(<App chats={first} />);
    return { root: page.container, told, show: (chats) => act(async () => { page.rerender(<App chats={chats} />); }), unmount: () => page.unmount() };
}

it('the session goes: the conversation given with it, or all along, opens', () => theSessionGoesAndAConversationOpens(open));
it('another config and one of its conversations: it is shown', () => anotherWorkspace(open, false));
it('the same during a reply', () => anotherWorkspace(open, true));
it('the list its parent keeps says all that the chat did', () => theParentsListOutlivesTheChat(open));
it('a chat with its own config leaves no question behind', () => aChatThatLeftAsksNothing(open));
it('nothing wrong is said of props that change together', () => nothingWrongIsSaid(open));
