<script setup lang="ts">
import { computed, ref, useTemplateRef, type Component } from 'vue';
import { mdiMagnify } from '@mdi/js';
import { filterGroups } from '@aparte/core/kit';
import { useRoleSlot, type KitProps } from '@aparte/vue/kit';
import { VSelect } from 'vuetify/components/VSelect';
import { VTextField } from 'vuetify/components/VTextField';
import { density, escape, focusSoon } from './look';

const p = defineProps<KitProps['select']>();
const slot = useRoleSlot();
const query = ref('');
const finder = useTemplateRef<{ $el: HTMLElement }>('finder');
const open = ref(false);
/** Vuetify's list has headings, not folds: every group is open, and each is asked for when the list opens. */
const items = computed(() =>
  p.groups.flatMap((group) => [
    ...(group.label === null ? [] : [{ type: 'subheader', title: group.label, value: `group:${group.id}` }]),
    ...group.options.map((o) => ({
      title: o.label,
      value: o.value,
      props: { subtitle: o.description ?? undefined, disabled: o.disabled },
    })),
    ...(group.loading ? [{ title: p.loadingLabel, value: `loading:${group.id}`, props: { disabled: true } }] : []),
  ]),
);
function menu(shown: boolean): void {
  open.value = shown;
  query.value = '';
  p.onOpenChange(shown);
  if (!shown) return;
  for (const group of p.groups) if (group.label !== null) p.onGroupOpen(group.id);
  seek();
}
/** On the search, and there again once Vuetify has given the focus to the row already chosen. */
function seek(): void {
  if (p.search) focusSoon(() => finder.value?.$el.querySelector('input'));
}
/** What the search leaves: a name, its second line or its group. Vuetify looks in the names alone. */
const kept = computed(() => filterGroups(p.groups, query.value).flatMap((group) => group.options));
const keeps = (_value: string, _query: string, item?: { value: unknown }): boolean =>
  kept.value.some((o) => o.value === item?.value);
function first(event: KeyboardEvent): void {
  if (event.isComposing) return;
  event.preventDefault();
  const found = kept.value.find((o) => !o.disabled);
  if (!found) return;
  p.onValue(found.value);
  menu(false);
}
const List = VSelect as Component; // its type is too deep for `vue-tsc`
</script>

<template>
  <component
    :is="List"
    data-aparte-part="trigger"
    :variant="emphasis === 'quiet' ? 'plain' : 'outlined'"
    :density="density[size]"
    hide-details
    :class="{ 'kit-quiet': emphasis === 'quiet' }"
    :label="hideLabel ? undefined : label"
    :aria-label="label"
    :placeholder="placeholder"
    persistent-placeholder
    :no-data-text="search?.empty"
    :disabled="disabled"
    :items="items"
    :list-props="{ 'aria-label': label, minWidth: search ? 260 : undefined }"
    :model-value="value"
    :menu="open"
    :search="query"
    :custom-filter="keeps"
    no-auto-scroll
    :menu-props="{
      attach: slot.layer,
      onAfterEnter: seek,
      contentProps: { onKeydown: (event: KeyboardEvent) => escape(event, () => menu(false)) },
    }"
    @keydown.capture="open && escape($event, () => menu(false))"
    @update:model-value="$event !== null && onValue($event as string)"
    @update:menu="menu"
  >
    <template v-if="search" #menu-header>
      <VTextField
        ref="finder"
        v-model="query"
        class="ma-2"
        variant="outlined"
        density="compact"
        hide-details
        :prepend-inner-icon="`svg:${mdiMagnify}`"
        :placeholder="search.placeholder"
        :aria-label="search.placeholder"
        @keydown.enter="first"
      />
    </template>
  </component>
</template>
