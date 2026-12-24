<script lang="ts">
  import type { AparteMessage } from '@aparte/core';
  import AparteChat from '../AparteChat.svelte';
  import type { View } from './a-session-in-the-wrapper';

  export let first: View;
  export let hold: unknown = undefined;
  void hold;
  let view = first;
  let list: AparteMessage[] = [];
  export const show = (next: View) => { view = next; };
  export const setList = (change: (l: AparteMessage[]) => AparteMessage[]) => { list = change(list); };
</script>

{#if view && 'session' in view}
  {#if view.held}
    <AparteChat session={view.session} messages={list} on:messagesChange={(e) => { list = e.detail; }} />
  {:else}
    <AparteChat session={view.session} />
  {/if}
{/if}
