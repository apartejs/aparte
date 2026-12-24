/** A session in Vue: see the story it plays. */
import { it } from 'vitest';
import { mount } from '@vue/test-utils';
import { defineComponent, h, nextTick, ref, shallowRef } from 'vue';
import { registerAllComponents, type AparteChatSession, type AparteMessage } from '@aparte/core';
import AparteChat from '../AparteChat.vue';
import { useChatSession } from '../../composables/useChatSession';
import { aListTheParentHolds, aSessionTheAppKeeps, aSessionTheComponentMakes, type SessionPage, type View } from './a-session-in-the-wrapper';

registerAllComponents();

async function open(first: View): Promise<SessionPage> {
    // `ref`, as an app writes it: the session is not wrapped by it.
    const view = ref<View>(first);
    const list = shallowRef<AparteMessage[]>([]);
    let made!: AparteChatSession;
    const Own = defineComponent({
        props: ['make'],
        setup({ make: { id, config, manager } }) {
            const session = made = useChatSession({ config, conversation: { manager, ...(id ? { id } : {}) } });
            return () => h(AparteChat, { session });
        },
    });
    const page = mount(defineComponent({
        setup: () => () => {
            const v = view.value;
            if (!v) return null;
            if ('make' in v) return h(Own, { key: v.make.id ?? 'new', make: v.make });
            return h(AparteChat, { session: v.session as AparteChatSession, ...(v.held ? { messages: list.value, 'onUpdate:messages': (m: AparteMessage[]) => { list.value = m; } } : {}) });
        },
    }), { attachTo: document.body });
    await nextTick();
    return {
        root: document.body,
        show: (next) => { view.value = next; return nextTick(); },
        setList: (change) => { list.value = change(list.value); return nextTick(); },
        made: () => made,
        unmount: () => page.unmount(),
    };
}

it('one the app keeps goes on unseen, and another takes its place', () => aSessionTheAppKeeps(open));
it('a list the parent holds stays an order', () => aListTheParentHolds(open));
it('one the component makes is closed with it', () => aSessionTheComponentMakes(open));
