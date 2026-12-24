<script lang="ts">
  import type { AparteChatSession, AparteSessionSnapshot } from '@aparte/core';
  import { sessionSnapshot } from '../../runes/chat-session.svelte.js';
  import SessionLine from './SessionLine.svelte';

  let { session, drawn, pinned = 0 }: { session: AparteChatSession; drawn: { list: number; lines: number }; pinned?: number } = $props();
  // svelte-ignore state_referenced_locally
  const snapshot = sessionSnapshot(session);
  const read = (s: AparteSessionSnapshot): AparteSessionSnapshot => { drawn.list += 1; return s; };
  const now = $derived(read(snapshot.current));
</script>

<b>{now.status}</b>
{#each now.messageIds as id (id)}<SessionLine {session} {id} {drawn} />{/each}
<!-- One component for good, and another message to show. -->
{#if now.messageIds.length}<i><SessionLine {session} id={now.messageIds[pinned]!} {drawn} /></i>{/if}
