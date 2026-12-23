<script lang="ts">
  import type { KitProps } from '../../kit/index.js';

  let { open, title, content }: KitProps<'dialog'> = $props();
</script>

<div role="dialog" aria-label={title} hidden={!open}>{@render content?.()}</div>
