<script lang="ts">
  import type { AparteChatSession, AparteMessage } from '@aparte/core';
  import { sessionMessage } from '../../runes/chat-session.svelte.js';

  let { session, id, drawn }: { session: AparteChatSession; id: string; drawn: { lines: number } } = $props();
  // svelte-ignore state_referenced_locally
  const message = sessionMessage(session, () => id);
  const said = (m?: AparteMessage): string => {
    drawn.lines += 1;
    return m ? (m.segments ?? []).map((s) => ('content' in s ? String(s.content) : '')).join('') || String(m.content) : '';
  };
</script>

<p>{said(message.current)}</p>
