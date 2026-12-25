<script setup lang="ts">
// The chat and its list, written with the wrapper's components: what an app writes.
import { onMounted, shallowRef, useTemplateRef } from 'vue'
import type { AparteConversationList, AparteMessage } from '@aparte/core'
import type { AparteKit } from '@aparte/core/kit'
import { AparteChat, AparteUi } from '@aparte/vue'
import { startRealChat, type RealChat } from '../../../../e2e/kit/realchat'

const { kit, height } = defineProps<{ kit: AparteKit | null; height: string }>()
/** What the measures and the gesture tests drive (`window.realchat`). */
const emit = defineEmits<{ ready: [chat: RealChat] }>()
const messages = shallowRef<AparteMessage[]>([])
const list = useTemplateRef<{ getElement(): HTMLElement }>('list')
const chat = useTemplateRef<{ getElement(): HTMLElement }>('chat')
const picker = { 'auto-select': true, searchable: true }
onMounted(() => {
  emit('ready', startRealChat(kit, {
    drawn: {
      list: list.value!.getElement() as AparteConversationList,
      chat: chat.value!.getElement(),
      setMessages: (next) => { messages.value = next },
    },
  }))
})
</script>

<template>
  <div class="chat-page" :style="{ display: 'grid', height }">
    <div class="chat-side" style="overflow: auto; padding: 8px"><AparteUi ref="list" name="aparte-conversation-list" /></div>
    <AparteChat ref="chat" v-model:messages="messages" style="min-width: 0; height: 100%">
      <template #toolbar><AparteUi name="aparte-model-selector" :props="picker" /></template>
    </AparteChat>
  </div>
</template>
