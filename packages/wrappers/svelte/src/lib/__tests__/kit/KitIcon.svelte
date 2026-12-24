<script lang="ts">
  import { useRoleSlot, type KitProps } from '../../kit/index.js';

  let { label, icon }: KitProps<'button'> = $props();
  const slot = useRoleSlot();
  const svg = $derived(icon ? slot.icon(icon) : '');
</script>

<button data-aparte-part="root" data-kit="icon" data-dir={slot.dir} aria-label={label}>{@html svg}</button>
