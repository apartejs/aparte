<script lang="ts">
  import type { AparteChatImperativeApi, AparteConfig, AparteMessage } from '@aparte/core';
  import AparteChat from '../../runes/AparteChat.svelte';

  let { config, bound = false }: { config: AparteConfig; bound?: boolean } = $props();
  let id = $state<string | null>(null);
  let lists = $state.raw<Record<string, AparteMessage[]>>({});
  let chat = $state.raw<AparteChatImperativeApi>();

  // With `bind:messages` there is one list, and the app puts it away as it opens another.
  let list = $state.raw<AparteMessage[]>([]);
  const away: Record<string, AparteMessage[]> = {};

  export const open = (to: string | null) => {
    if (bound) {
      const now = chat!.getConversationId();
      if (now) away[now] = list;
      list = away[to ?? ''] ?? [];
    }
    id = to;
  };
  export const getChat = () => chat;
  const keep = (m: AparteMessage[]) => { lists = { ...lists, [chat!.getConversationId() ?? '']: m }; };
  const created = (to: string) => { lists = { ...lists, [to]: lists[to] ?? lists[''] ?? [], '': [] }; id = to; };
</script>

{#if bound}
  <AparteChat bind:this={chat} {config} conversationId={id} bind:messages={list} onconversationCreated={(to: string) => { id = to; }} />
{:else}
  <AparteChat
    bind:this={chat} {config} conversationId={id} messages={lists[id ?? ''] ?? []}
    onmessagesChange={keep} onconversationCreated={created}
  />
{/if}
