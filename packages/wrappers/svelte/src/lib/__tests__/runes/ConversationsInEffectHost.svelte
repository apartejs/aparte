<script lang="ts">
  /** Calls `init` in an effect, beside something of the page that answers a change of the config, as the chat does. */
  import { createConversations } from '../../index.js';
  import type { AparteConfig, AparteStorageAdapter } from '@aparte/core';

  let { config, adapter, ran }: { config: AparteConfig; adapter: AparteStorageAdapter; ran: number[] } = $props();
  const conversations = createConversations();
  let tick = $state(0);
  $effect(() => config.subscribe(() => { tick += 1; }));
  $effect(() => {
    ran.push(ran.length);
    void conversations.init(adapter, config);
  });
</script>

<p>{tick}</p>
