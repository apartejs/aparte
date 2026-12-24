<script lang="ts">
  import type { KitProps } from '../../kit/index.js';

  let { open, onAct }: KitProps<'menu'> = $props();
</script>

{#if open}<button id="entry" onclick={() => onAct('a')}>A</button>{/if}
