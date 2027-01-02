<script lang="ts" generics="D = unknown">
  /**
   * Your own Svelte component as a view beside the chat.
   *
   * `<AparteViewUI type="map" label="Map" icon="globe">{#snippet children(view)}<CityMap at={view.data} />{/snippet}</AparteViewUI>`
   * tells every `<aparte-views>` of the page of that kind, for as long as it is mounted. The person
   * opens as many as they like. The snippet is mounted in each with the contexts of where you put the
   * declaration, and keeps its state while its tab is out of sight.
   *
   * Underneath it is core's `registerView`. Nothing is declared in a server render.
   */
  import { getAllContexts, untrack, type Snippet } from 'svelte';
  import { registerView } from '@aparte/core';
  import type { AparteConfig, AparteView, AparteViewType } from '@aparte/core';
  import { mountSnippet } from './mount-snippet.svelte.js';

  let {
    type,
    label,
    icon,
    keys,
    unique,
    listed,
    hint,
    follows,
    opens,
    items,
    config,
    children,
  }: Omit<AparteViewType<D>, 'id' | 'mount'> & {
    /** The kind, a name of yours: `'map'`. What `open()` takes. */
    type: string;
    /** The config to declare it on. Defaults to the global one. */
    config?: AparteConfig;
    /** What to draw for one view: what it was opened on (`data`), and what to say of it (`update`, `close`). */
    children: Snippet<[AparteView<D>]>;
  } = $props();

  // Readable only while the component initialises.
  const context = getAllContexts();
  const follow = $derived(follows?.join(' ') ?? '');
  const tools = $derived(Object.keys(opens ?? {}).join(' '));
  const has = $derived(items !== undefined);
  let back: (() => void) | null = null;

  $effect(() => {
    const kind = { id: type, label, icon, keys, unique, listed, hint, follows: follow ? follow.split(' ') : [] };
    const names = tools ? tools.split(' ') : [];
    const lists = has;
    const target = config;
    untrack(() => {
      const before = back;
      // The new one first: the views open on a kind stay when a word of it changes.
      back = registerView<D>({
        ...kind,
        // Read when a line is drawn or pressed: a function written in a template is the last one.
        ...(names.length ? { opens: Object.fromEntries(names.map((tool) => [tool, (call) => opens?.[tool]?.(call)])) } : {}),
        ...(lists ? { items: (conversation) => items?.(conversation) ?? [] } : {}),
        mount: (host, view) => mountSnippet(host, () => children, view, context),
      }, target);
      before?.();
    });
  });
  $effect(() => () => { back?.(); back = null; });
</script>
