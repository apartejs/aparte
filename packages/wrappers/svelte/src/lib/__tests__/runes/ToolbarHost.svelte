<script lang="ts">
  import type { AparteComposerLayout, AparteMessageLayout } from '@aparte/core';
  import AparteChat from '../../runes/AparteChat.svelte';

  /** A toolbar that comes and goes, and what the chat is told. */
  let { bar = false, ...rest }: { bar?: boolean; attachments?: boolean; composerLayout?: AparteComposerLayout; messageLayout?: AparteMessageLayout } = $props();
</script>

{#snippet controls()}<i></i>{/snippet}
<AparteChat {...rest} toolbar={bar ? controls : undefined} />
