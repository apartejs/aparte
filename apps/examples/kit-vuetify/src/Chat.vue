<script setup lang="ts">
/** The chat and its list, written with the wrapper's components: what an app writes. */
import { onMounted, ref, useTemplateRef } from 'vue';
import type { AparteChatImperativeApi, AparteConversationList } from '@aparte/core';
import type { AparteKit } from '@aparte/core/kit';
import { AparteChat, AparteUi, type AparteMessage, type AparteUiHandle } from '@aparte/vue';
import { startRealChat } from '../../../../e2e/kit/realchat';

const p = defineProps<{ kit: AparteKit | null; height: string }>();
const PICKER = { 'auto-select': true, searchable: true };
const messages = ref<AparteMessage[]>([]);
const list = useTemplateRef<AparteUiHandle>('list');
const chat = useTemplateRef<AparteChatImperativeApi>('chat');
onMounted(() => {
    startRealChat(p.kit, { drawn: {
        list: list.value!.getElement<AparteConversationList>()!,
        chat: chat.value!.getElement()!,
        setMessages: (next) => { messages.value = next; },
    } });
});
</script>

<template>
  <div class="chat-page" :style="{ height }">
    <div class="chat-side"><AparteUi ref="list" name="aparte-conversation-list" /></div>
    <AparteChat ref="chat" v-model:messages="messages" style="min-width: 0; height: 100%">
      <template #toolbar><AparteUi name="aparte-model-selector" :props="PICKER" /></template>
    </AparteChat>
  </div>
</template>
