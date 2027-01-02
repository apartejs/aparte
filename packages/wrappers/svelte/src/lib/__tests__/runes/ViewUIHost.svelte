<script lang="ts">
  /** A page declaring a kind of view, with a context of its own. */
  import { setContext } from 'svelte';
  import AparteViewUI from '../../runes/AparteViewUI.svelte';
  import ViewUICity from './ViewUICity.svelte';

  let { label = 'Map', on = true }: { label?: string; on?: boolean } = $props();
  setContext('theme', 'brass');
</script>

{#if on}
  <AparteViewUI type="map" {label} items={(conversation) => [{ id: 'map:lyon', label: `Lyon, ${conversation}`, data: { city: 'Lyon' } }]}>
    {#snippet children(view)}<ViewUICity view={view as never} />{/snippet}
  </AparteViewUI>
{/if}
