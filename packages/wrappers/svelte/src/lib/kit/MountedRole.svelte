<script lang="ts">
  import type { RoleSlot } from '@aparte/core/kit';
  import { setContext, untrack } from 'svelte';
  import { SLOT, type AnyRole, type Cell } from './cell.svelte.js';

  let { component: Role, cell, slot }: { component: AnyRole; cell: Cell; slot: RoleSlot } = $props();
  // What core says again (an icon set, a reading direction) comes with the props: read with them.
  const again = <T>(read: () => T): T => { void cell.props; return read(); };
  setContext(SLOT, Object.create(untrack(() => slot), {
    icon: { value: (name: string) => again(() => slot.icon(name)) },
    dir: { get: () => again(() => slot.dir) },
  }));

  let broken = false;
  // Rendering and effects only: an error thrown by a click does not come here. Told a microtask
  // later, never in the middle of a render: core takes the component down at once.
  const onerror = (error: unknown): void => {
    broken = true;
    queueMicrotask(() => slot.failed(error));
  };
  $effect(() => {
    void cell.props;
    untrack(() => { if (!broken) slot.ready(); });
  });
</script>

<svelte:boundary {onerror}>
  <Role {...cell.drawn} />
  {#snippet failed()}{/snippet}
</svelte:boundary>
