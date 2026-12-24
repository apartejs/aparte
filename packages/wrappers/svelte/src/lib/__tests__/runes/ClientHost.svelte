<script lang="ts">
  // Probe: `createAparteClient` uses Svelte's onMount/onDestroy, so it can only run
  // inside a component. The api travels OUT through a callback prop, as a consumer of a
  // factory-in-a-component would have it.
  import { untrack } from 'svelte';
  import { createAparteClient } from '../../index.js';
  import type { AparteClientOptions } from '@aparte/core';

  let { options = {}, onReady = () => {} }: { options?: AparteClientOptions; onReady?: (api: ReturnType<typeof createAparteClient>) => void } = $props();

  untrack(() => onReady(createAparteClient(options)));
</script>

<div data-client-host></div>
