<script setup lang="ts" generic="D = unknown">
/**
 * Your own Vue component as a view beside the chat.
 *
 * `<AparteViewUI type="map" label="Map" icon="globe" v-slot="{ view }"><CityMap :at="view.data" /></AparteViewUI>`
 * tells every `<aparte-views>` of the page of that kind, for as long as it is mounted. The person opens
 * as many as they like. The slot is teleported into each, so it renders from where you put the
 * declaration, and keeps its state while its tab is out of sight.
 *
 * Underneath it is core's `registerView`. Nothing is declared in a server render.
 */
import { onBeforeUnmount, onMounted, toRaw, watch } from 'vue';
import { registerView } from '@aparte/core';
import type { AparteConfig, AparteView, AparteViewType } from '@aparte/core';
import { useMountedEntries } from '../composables/useMountedViews.js';

const props = withDefaults(defineProps<{
    /** The kind, a name of yours: `'map'`. What `open()` takes. */
    type: string;
    /** What the list and its tabs say. */
    label: string;
    /** A name of the icon set, or an SVG of yours. */
    icon?: string;
    /** Its shortcut, shown in the list and heard on the page: `'Ctrl+Shift+M'`. */
    keys?: string;
    /** One tab at most. */
    unique?: boolean;
    /** `false`: left out of the `+`, for a kind your own code opens. */
    listed?: boolean;
    /** A word after its name in the list. */
    hint?: string;
    /** The tools it goes with: its tab joins the row, marked, when the agent runs one. */
    follows?: readonly string[];
    /** The tools whose lines in the chat open it, by name. */
    opens?: AparteViewType<D>['opens'];
    /** What a conversation has of this kind, listed by name at the end of the `+`. */
    items?: AparteViewType<D>['items'];
    /** The config to declare it on. Defaults to the global one. */
    config?: AparteConfig;
}>(), { icon: undefined, keys: undefined, listed: true, hint: undefined, follows: undefined, opens: undefined, items: undefined, config: undefined });

defineSlots<{
    /** What to draw for one view: what it was opened on (`data`), and what to say of it (`update`, `close`). */
    default(props: { view: AparteView<D> }): unknown;
}>();

const { entries, mount } = useMountedEntries<AparteView>();
let back: (() => void) | null = null;
const config = () => (props.config ? toRaw(props.config) : undefined);
const tools = () => Object.keys(props.opens ?? {});

onMounted(() => {
    watch(
        [
            () => props.type, config, () => props.label, () => props.icon, () => props.keys, () => props.unique,
            () => props.listed, () => props.hint, () => props.follows?.join(' '), () => tools().join(' '), () => props.items !== undefined,
        ],
        () => {
            const before = back;
            // The new one first: the views open on a kind stay when a word of it changes.
            back = registerView({
                id: props.type, label: props.label, icon: props.icon, keys: props.keys, unique: props.unique, listed: props.listed, hint: props.hint,
                follows: [...(props.follows ?? [])],
                // Read when a line is drawn or pressed: a function written in a render is the last one.
                ...(tools().length ? { opens: Object.fromEntries(tools().map((tool) => [tool, (call) => props.opens?.[tool]?.(call)])) } : {}),
                ...(props.items ? { items: (conversation) => props.items?.(conversation) ?? [] } : {}),
                mount,
            }, config());
            before?.();
        },
        { immediate: true },
    );
});
onBeforeUnmount(() => { back?.(); back = null; });
</script>

<template>
    <Teleport v-for="entry in entries" :key="entry.key" :to="entry.host">
        <slot :view="(entry.view as AparteView<D>)" />
    </Teleport>
</template>
