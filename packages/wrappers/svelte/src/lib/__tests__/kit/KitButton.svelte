<script lang="ts">
  import { getContext } from 'svelte';
  import { useRoleSlot, type KitProps } from '../../kit/index.js';

  let { label, disabled, onAct }: KitProps<'button'> = $props();
  const slot = useRoleSlot();
  const theme = getContext<{ now: string } | undefined>('theme');
  const said = $derived.by(() => { if (label === 'Bad') throw new Error('no'); return `${label}, ${theme?.now ?? 'no app around'}`; });
</script>

<button data-aparte-part="root" data-kit="button" data-dir={slot.dir} {disabled} onclick={() => onAct()}>{said}</button>
