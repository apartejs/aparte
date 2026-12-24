<script lang="ts">
  // An app that provides a theme above a chat and a list of conversations.
  import { setContext, untrack } from 'svelte';
  import type { AparteConfig, AparteMessage } from '@aparte/core';
  import AparteChat from '../../runes/AparteChat.svelte';
  import AparteUi from '../../runes/AparteUi.svelte';

  let { theme = { now: 'day' }, config, messages = [], conversations = [] }: { theme?: { now: string }; config?: AparteConfig; messages?: AparteMessage[]; conversations?: unknown[] } = $props();
  setContext('theme', untrack(() => theme));
</script>

<AparteUi name="aparte-conversation-list" props={{ conversations }} />
<AparteChat {config} {messages} />
