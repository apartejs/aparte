/** A chat and its props in Vue: see the story each plays. */
import { it } from 'vitest';
import { mount } from '@vue/test-utils';
import { defineComponent, h, nextTick, shallowRef } from 'vue';
import { registerAllComponents, type AparteMessage } from '@aparte/core';
import AparteChat from '../AparteChat.vue';
import { useChatSession } from '../../composables/useChatSession';
import {
    aChatThatLeftAsksNothing, anotherWorkspace, nothingWrongIsSaid, theParentsListOutlivesTheChat, theSessionGoesAndAConversationOpens,
    type ChatProps, type ChatsPage,
} from './a-chat-and-its-props';

registerAllComponents();

async function open(first: ChatProps[]): Promise<ChatsPage> {
    const told: ChatsPage['told'] = new Map();
    const chats = shallowRef(first);
    const draw = (chat: ChatProps, session = chat.session) => h(AparteChat, {
        key: chat.key, id: `chat-${chat.key}`, session, conversationId: chat.conversationId ?? null, config: chat.config,
        onMessagesChange: (list: AparteMessage[]) => { told.set(chat.key, [...(told.get(chat.key) ?? []), list]); },
    });
    const Own = defineComponent({
        props: ['chat'],
        setup(props: { chat: ChatProps }) {
            const session = useChatSession({ config: props.chat.makes! });
            return () => draw(props.chat, session);
        },
    });
    const page = mount(defineComponent({ setup: () => () => chats.value.map((c) => (c.makes ? h(Own, { key: c.key, chat: c }) : draw(c))) }), { attachTo: document.body });
    await nextTick();
    return { root: document.body, told, show: (next) => { chats.value = next; return nextTick(); }, unmount: () => page.unmount() };
}

it('the session goes: the conversation given with it, or all along, opens', () => theSessionGoesAndAConversationOpens(open));
it('another config and one of its conversations: it is shown', () => anotherWorkspace(open, false));
it('the same during a reply', () => anotherWorkspace(open, true));
it('the list its parent keeps says all that the chat did', () => theParentsListOutlivesTheChat(open));
it('a chat with its own config leaves no question behind', () => aChatThatLeftAsksNothing(open));
it('nothing wrong is said of props that change together', () => nothingWrongIsSaid(open));
