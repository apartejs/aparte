<script lang="ts">
  /*
   * An element typed from its spec (`AparteSvelteElement`, see `fx-widget-spec.ts`), as a Svelte
   * app writes it: never mounted, its types checked by `typecheck:tests`.
   */
  import './fx-widget-spec.js';

  let { items = ['a'] }: { items?: string[] } = $props();
  let picked = $state.raw<string[]>([]);
  export function seen(): string[] {
    return picked;
  }
</script>

<fx-widget label="Hi" compact="" {items} onfx-widget-pick={(e) => { picked = [...picked, e.detail.value]; }}></fx-widget>
