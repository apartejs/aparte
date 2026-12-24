<script lang="ts">
  import type { AparteMessage } from '@aparte/core';
  import AparteChat from '../AparteChat.svelte';
  import type { ChatProps, ChatsPage } from './a-chat-and-its-props';

  export let first: ChatProps[];
  export let told: ChatsPage['told'];
  let chats = first;
  export const show = (next: ChatProps[]) => { chats = next; };
  const tell = (key: string) => (e: CustomEvent<AparteMessage[]>) => { told.set(key, [...(told.get(key) ?? []), e.detail]); };
</script>

{#each chats as chat (chat.key)}
  <AparteChat id={`chat-${chat.key}`} session={chat.session} conversationId={chat.conversationId ?? null} config={chat.config} on:messagesChange={tell(chat.key)} />
{/each}
