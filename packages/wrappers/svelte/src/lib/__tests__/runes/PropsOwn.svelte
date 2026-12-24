<script lang="ts">
  import type { AparteMessage } from '@aparte/core';
  import AparteChat from '../../runes/AparteChat.svelte';
  import { createAparteSession } from '../../runes/chat-session.svelte.js';
  import type { ChatProps } from '../a-chat-and-its-props';

  let { chat, tell }: { chat: ChatProps; tell: (list: AparteMessage[]) => void } = $props();
  // svelte-ignore state_referenced_locally
  const session = createAparteSession({ config: chat.makes! });
</script>

<AparteChat id={`chat-${chat.key}`} {session} onmessagesChange={tell} />
