<script lang="ts">
  import type { AparteMessage } from '@aparte/core';
  import AparteChat from '../../runes/AparteChat.svelte';
  import type { Given } from './gestures-of-a-parent';

  let { first }: { first: Given } = $props();
  // svelte-ignore state_referenced_locally
  let given = $state.raw(first);
  let list = $state.raw<AparteMessage[]>([]);
  export const give = (next: Partial<Given>) => { given = { ...given, ...next }; };
  export const held = () => list;
  const back = (now: AparteMessage[]) => {
    if (given.late === 0) { list = now; return; }
    const copy = structuredClone(now);
    setTimeout(() => { list = copy; }, given.late);
  };
</script>

{#key given.at}
  <AparteChat config={given.config} conversationId={given.id} messages={list} onmessagesChange={back} />
{/key}
