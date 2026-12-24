<script lang="ts">
  import type { AparteChatSession, AparteConfig, AparteConversationManager } from '@aparte/core';
  import AparteChat from '../../runes/AparteChat.svelte';
  import { createAparteSession } from '../../runes/chat-session.svelte.js';

  let { make, hold }: { make: { config: AparteConfig; manager: AparteConversationManager; id?: string }; hold: (s: AparteChatSession) => void } = $props();
  // svelte-ignore state_referenced_locally
  const session = createAparteSession({ config: make.config, conversation: { manager: make.manager, ...(make.id ? { id: make.id } : {}) } });
  // svelte-ignore state_referenced_locally
  hold(session);
</script>

<AparteChat {session} />
