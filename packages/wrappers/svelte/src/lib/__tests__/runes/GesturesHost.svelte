<script lang="ts">
  import type { AparteMessage } from '@aparte/core';
  import AparteChat from '../../runes/AparteChat.svelte';
  import type { Given } from './gestures-of-a-parent';

  let { first }: { first: Given } = $props();
  // svelte-ignore state_referenced_locally
  let given = $state.raw(first);
  let lists = $state.raw<Record<string, AparteMessage[]>>({});
  const key = $derived(given.lists ? given.id ?? '' : '');
  const list = $derived(lists[key] ?? []);
  export const give = (next: Partial<Given>) => { given = { ...given, ...next }; };
  export const held = () => list;
  export const write = (change: (list: AparteMessage[]) => AparteMessage[]) => keep(key, change(list));
  const keep = (at: string, now: AparteMessage[]) => { lists = { ...lists, [at]: now }; };
  const back = (now: AparteMessage[]) => {
    const at = key;
    if (given.late === 0) { keep(at, now); return; }
    const copy = structuredClone(now);
    setTimeout(() => keep(at, copy), given.late);
  };
</script>

{#key given.at}
  <AparteChat config={given.config} conversationId={given.id} messages={given.rows ? list.map((m) => ({ ...m })) : list} onmessagesChange={back} />
{/key}
