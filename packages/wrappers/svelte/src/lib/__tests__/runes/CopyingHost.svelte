<!-- A parent that makes its list again at each of its renders. -->
<script lang="ts">
  import type { AparteChatImperativeApi } from '@aparte/core';
  import type { AparteMessage } from '../../types.js';
  import AparteChat from '../../runes/AparteChat.svelte';
  let rows = $state.raw<AparteMessage[]>([]);
  let tick = $state(0);
  let chat = $state<AparteChatImperativeApi>();
  const list = $derived.by(() => { void tick; return rows.map((m) => ({ ...m })); });
  export function render(): void { tick += 1; }
  export function api(): AparteChatImperativeApi { return chat!; }
</script>

<AparteChat bind:this={chat} messages={list} onmessagesChange={(next: AparteMessage[]) => { rows = next.map((m) => ({ ...m })); }} />
