<script lang="ts">
  import type { AparteMessage } from '@aparte/core';
  import AparteChat from '../../runes/AparteChat.svelte';
  import type { ChatProps, ChatsPage } from '../a-chat-and-its-props';
  import PropsOwn from './PropsOwn.svelte';

  let { first, told }: { first: ChatProps[]; told: ChatsPage['told'] } = $props();
  // svelte-ignore state_referenced_locally
  let chats = $state.raw(first);
  export const show = (next: ChatProps[]) => { chats = next; };
  const tell = (key: string) => (list: AparteMessage[]) => { told.set(key, [...(told.get(key) ?? []), list]); };
</script>

{#each chats as chat (chat.key)}
  {#if chat.makes}
    <PropsOwn {chat} tell={tell(chat.key)} />
  {:else}
    <AparteChat id={`chat-${chat.key}`} session={chat.session} conversationId={chat.conversationId ?? null} config={chat.config} onmessagesChange={tell(chat.key)} />
  {/if}
{/each}
