<script lang="ts">
  import type { AparteChatImperativeApi, AparteConfig, AparteMessage } from '@aparte/core';
  import AparteChat from '../AparteChat.svelte';

  export let config: AparteConfig;
  let id: string | null = null;
  let lists: Record<string, AparteMessage[]> = {};
  let chat: AparteChatImperativeApi;
  export const open = (to: string | null) => { id = to; };
  export const getChat = () => chat;
  const keep = (m: AparteMessage[]) => { lists = { ...lists, [chat.getConversationId() ?? '']: m }; };
  const created = (to: string) => { lists = { ...lists, [to]: lists[to] ?? lists[''] ?? [], '': [] }; id = to; };
</script>

<AparteChat
  bind:this={chat} {config} conversationId={id} messages={lists[id ?? ''] ?? []}
  on:messagesChange={(e) => keep(e.detail)} on:conversationCreated={(e) => created(e.detail)}
/>
