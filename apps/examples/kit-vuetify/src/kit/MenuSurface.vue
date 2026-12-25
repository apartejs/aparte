<script setup lang="ts">
/** A `VMenu` around a button, or at a point. */
import { onBeforeUnmount, useTemplateRef, watch } from 'vue';
import type { MenuBody, OpenCause, Point } from '@aparte/core/kit';
import { useRoleSlot } from '@aparte/vue/kit';
import { VMenu } from 'vuetify/components/VMenu';
import { VList, VListItem } from 'vuetify/components/VList';
import Entries from './Entries.vue';
import { cutExit, escape, focusSoon } from './look';

const p = defineProps<{ menu: MenuBody; label: string; at?: Point | null }>();
const slot = useRoleSlot();
const list = useTemplateRef<{ $el: HTMLElement }>('list');
/** Opened with the mouse, Vuetify leaves the focus on the button: a menu of the chat takes it. */
watch(
  () => p.menu.open,
  (open) => {
    if (open)
      focusSoon(() =>
        p.menu.open
          ? (list.value?.$el.querySelector<HTMLElement>('[role^=menuitem]:not([aria-disabled])') ?? list.value?.$el)
          : null,
      );
  },
  { immediate: true, flush: 'post' },
);
/** Until then an Escape is pressed on the button, or on nothing: it closes this menu, and not a dialog of the app's around. */
function early(event: KeyboardEvent): void {
  const { activeElement } = slot.layer.getRootNode() as Document | ShadowRoot;
  if (!slot.layer.contains(activeElement)) escape(event, () => p.menu.onOpenChange(false, 'escape'));
}
watch(
  () => p.menu.open,
  (open) => (open ? addEventListener : removeEventListener)('keydown', early, true),
  { immediate: true },
);
onBeforeUnmount(() => removeEventListener('keydown', early, true));
let outside = false;
/** Vuetify says that it closes, not why. */
function ask(open: boolean): void {
  const cause: OpenCause = outside ? 'outside' : window.event?.type === 'click' ? 'trigger' : 'other';
  outside = false;
  p.menu.onOpenChange(open, cause);
}
function pick(id: string): void {
  p.menu.onAct(id);
  cutExit(slot.layer, () => p.menu.open);
}
</script>

<template>
  <VMenu
    :model-value="menu.open"
    :attach="slot.layer"
    :close-on-content-click="false"
    :target="at ? [at.x, at.y] : undefined"
    @update:model-value="ask"
    @click:outside="outside = true"
    @after-leave="menu.onClosed()"
  >
    <template v-if="!at" #activator="{ props: opens }"><slot name="trigger" :props="opens" /></template>
    <VList
      ref="list"
      min-width="220"
      role="menu"
      density="compact"
      :aria-label="label"
      :aria-busy="menu.entries === null"
      @keydown="escape($event, () => menu.onOpenChange(false, 'escape'))"
    >
      <VListItem v-if="menu.entries === null" role="status" :title="menu.loadingLabel" disabled />
      <Entries v-else :entries="menu.entries" @pick="pick" @close="menu.onOpenChange(false, 'escape')" />
    </VList>
  </VMenu>
</template>
