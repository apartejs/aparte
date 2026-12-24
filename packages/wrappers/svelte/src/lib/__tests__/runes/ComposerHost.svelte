<script lang="ts">
  // A chat whose composer is the app's own.
  import AparteChat from '../../runes/AparteChat.svelte';

  let { attachments = false }: { attachments?: boolean } = $props();
</script>

<AparteChat {attachments}>
  {#snippet composer()}<div class="my-custom-composer">mine</div>{/snippet}
</AparteChat>
