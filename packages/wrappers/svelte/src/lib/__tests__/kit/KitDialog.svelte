<script lang="ts">
  import { getContext } from 'svelte';
  import type { KitProps } from '../../kit/index.js';

  let { open, title, content }: KitProps<'dialog'> = $props();
  const theme = getContext<{ now: string } | undefined>('theme');
</script>

{#if open}<div role="dialog" data-kit="dialog" aria-label={title}>{title}, {theme?.now ?? 'no app around'}{@render content?.()}</div>{/if}
