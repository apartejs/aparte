<script lang="ts" module>
  export const seen = { made: 0 };
</script>

<script lang="ts">
  import { getContext } from 'svelte';
  import type { AparteView } from '@aparte/core';

  let { view }: { view: AparteView<{ city: string }> } = $props();
  const mine = ++seen.made;
  const theme = getContext<string>('theme');
</script>

<button onclick={() => view.update({ label: view.data?.city })}><count-connects></count-connects>{`${view.data?.city} ${theme} ${mine} ${view.shown}`}</button>
