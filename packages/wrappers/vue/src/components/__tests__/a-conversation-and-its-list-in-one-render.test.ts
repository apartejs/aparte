/** A parent that changes `conversationId` and `messages` in one render: see the story it plays. */
import { it } from 'vitest';
import { mount } from '@vue/test-utils';
import { defineComponent, h, nextTick, ref, shallowRef } from 'vue';
import { registerAllComponents } from '@aparte/core';
import type { AparteChatImperativeApi, AparteMessage } from '@aparte/core';
import AparteChat from '../AparteChat.vue';
import { aListPerConversation } from './a-list-per-conversation';

registerAllComponents();

it('each conversation keeps its own messages', async () => {
    let unmount = (): void => undefined;
    await aListPerConversation(async (config) => {
        const chat = shallowRef<AparteChatImperativeApi | null>(null);
        const id = ref<string | null>(null);
        const lists = shallowRef<Record<string, AparteMessage[]>>({});
        const page = mount(defineComponent({
            setup: () => () => h(AparteChat, {
                ref: chat as never, config, conversationId: id.value,
                messages: lists.value[id.value ?? ''] ?? [],
                'onUpdate:messages': (m: AparteMessage[]) => { lists.value = { ...lists.value, [chat.value!.getConversationId() ?? '']: m }; },
                onConversationCreated: (created: string) => {
                    lists.value = { ...lists.value, [created]: lists.value[created] ?? lists.value[''] ?? [], '': [] };
                    id.value = created;
                },
            }),
        }), { attachTo: document.body });
        unmount = () => page.unmount();
        await nextTick();
        return { root: page.element.parentElement!, chat: () => chat.value!, open: (to) => { id.value = to; return nextTick(); } };
    });
    unmount();
});
