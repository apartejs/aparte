<script lang="ts">
  // What a snippet's component does on mount: talk to a core element it rendered. Its onMount
  // runs before the chat's, so the element has to be live by then.
  import { onMount } from 'svelte';

  let { seen }: { seen: { drawn: boolean | null } } = $props();
  let el: HTMLElement;
  onMount(() => { seen.drawn = !!el.querySelector('button'); });
</script>

<aparte-composer-send bind:this={el}></aparte-composer-send>
