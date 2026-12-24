<script lang="ts">
  /*
   * `<aparte-conversation-list>` as a Svelte app writes it: the rows as a binding, the active
   * conversation as an attribute, the events as event attributes. Mounted by `elements.test.ts`;
   * its types are checked by `typecheck:tests` all the same.
   */
  import type { AparteConversationListItem, AparteConversationSelectDetail } from '@aparte/core';

  // `activeId` is a `string | null`, as `createConversations()` gives it.
  let { rows = [{ id: 'c1', title: 'First' }, { id: 'c2', title: 'Second' }], activeId = null }: { rows?: AparteConversationListItem[]; activeId?: string | null } = $props();
  let picked = $state.raw<AparteConversationSelectDetail[]>([]);
  let deleted = $state.raw<string[]>([]);

  export function events(): { picked: AparteConversationSelectDetail[]; deleted: string[] } {
    return { picked, deleted };
  }
</script>

<aparte-conversation-list
  conversations={rows}
  active-id={activeId}
  onaparte-conversation-select={(e) => { picked = [...picked, e.detail]; }}
  onaparte-conversation-delete={(e) => { deleted = [...deleted, e.detail.id]; }}
></aparte-conversation-list>
