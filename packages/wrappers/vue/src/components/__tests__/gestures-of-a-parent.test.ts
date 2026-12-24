/** The gestures of `gestures-of-a-parent.ts`, in Vue. */
import { afterEach, it } from 'vitest';
import { mount } from '@vue/test-utils';
import { defineComponent, h, nextTick, shallowReactive, shallowRef } from 'vue';
import { registerAllComponents, type AparteMessage } from '@aparte/core';
import AparteChat from '../AparteChat.vue';
import { aLateCopyOfTheOneLeft, theOpenOneClickedAgain, twoCuts, type Open } from './gestures-of-a-parent';

registerAllComponents();
afterEach(() => { document.body.innerHTML = ''; });
const open: Open = async (first) => {
    const given = shallowReactive({ ...first }), list = shallowRef<AparteMessage[]>([]);
    const back = (now: AparteMessage[]): void => {
        if (given.late === 0) { list.value = now; return; }
        const copy = structuredClone(now);
        setTimeout(() => { list.value = copy; }, given.late);
    };
    const page = mount(defineComponent({ setup: () => () => h('main', [h(AparteChat, { key: given.at, config: given.config, conversationId: given.id, messages: list.value, onMessagesChange: back })]) }), { attachTo: document.body });
    await nextTick();
    return { root: page.element as HTMLElement, give: (next) => { Object.assign(given, next); return nextTick(); }, held: () => list.value, close: () => page.unmount() };
};
it('a late copy of the conversation left (read at once)', () => aLateCopyOfTheOneLeft(open, false));
it('a late copy of the conversation left (its messages read as it opens)', () => aLateCopyOfTheOneLeft(open, true));
it('the open conversation clicked again keeps what is being typed', () => theOpenOneClickedAgain(open));
it('two replies cut, one after the other, are both marked in the list of the parent', () => twoCuts(open));
