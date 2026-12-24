<script lang="ts">
  import type { AparteChatSession, AparteMessage } from '@aparte/core';
  import AparteChat from '../../runes/AparteChat.svelte';
  import type { View } from '../a-session-in-the-wrapper';
  import SessionOwn from './SessionOwn.svelte';

  let { first, hold }: { first: View; hold: (s: AparteChatSession) => void } = $props();
  // `$state`, as an app writes it: the session is not wrapped by it.
  // svelte-ignore state_referenced_locally
  let view = $state(first);
  let list = $state<AparteMessage[]>([]);
  export const show = (next: View) => { view = next; };
  export const setList = (change: (l: AparteMessage[]) => AparteMessage[]) => { list = change(list); };
</script>

{#if view && 'make' in view}
  {#key view.make.id}
    <SessionOwn make={view.make} {hold} />
  {/key}
{:else if view?.held}
  <AparteChat session={view.session} bind:messages={list} />
{:else if view}
  <AparteChat session={view.session} />
{/if}
