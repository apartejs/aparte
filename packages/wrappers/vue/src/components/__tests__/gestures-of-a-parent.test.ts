/** The gestures of `gestures-of-a-parent.ts`, in Vue. */
import { afterEach, it } from 'vitest';
import { mount } from '@vue/test-utils';
import { defineComponent, h, nextTick, shallowReactive, shallowRef } from 'vue';
import { registerAllComponents, type AparteMessage } from '@aparte/core';
import AparteChat from '../AparteChat.vue';
import { aCopyDuringTheNextReply, aLateCopyOfTheOneLeft, aListBuiltAtEachRender, aNewChatWhileOneIsRead, aNoticeAfterALateCopy, anotherListBeforeTheReply, oneListEach, theOpenOneClickedAgain, twoCuts, type Open } from './gestures-of-a-parent';

registerAllComponents();
afterEach(() => { document.body.innerHTML = ''; });
const open: Open = async (first) => {
    const given = shallowReactive({ ...first }), lists = shallowRef<Record<string, AparteMessage[]>>({});
    const key = (): string => (given.lists ? given.id ?? '' : '');
    const keep = (at: string, list: AparteMessage[]): void => { lists.value = { ...lists.value, [at]: list }; };
    const back = (now: AparteMessage[]): void => {
        const at = key();
        if (given.late === 0) { keep(at, now); return; }
        const copy = structuredClone(now);
        setTimeout(() => keep(at, copy), given.late);
    };
    const messages = (): AparteMessage[] => {
        const list = lists.value[key()] ?? [];
        return given.rows ? list.map((m) => ({ ...m })) : list;
    };
    const page = mount(defineComponent({ setup: () => () => h('main', { 'data-turn': given.turn }, [h(AparteChat, { key: given.at, config: given.config, conversationId: given.id, messages: messages(), onMessagesChange: back })]) }), { attachTo: document.body });
    await nextTick();
    return { root: page.element as HTMLElement, give: (next) => { Object.assign(given, next); return nextTick(); }, held: () => lists.value[key()] ?? [], write: (change) => { keep(key(), change(lists.value[key()] ?? [])); return nextTick(); }, close: () => page.unmount() };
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
