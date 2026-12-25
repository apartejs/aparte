<script setup lang="ts">
import type { KitProps } from '@aparte/vue/kit';
import { VTab, VTabs } from 'vuetify/components/VTabs';

const p = defineProps<KitProps['tabs']>();
/** Vuetify's arrows move the focus alone: a step of a question is shown as it takes it. */
function follow(event: KeyboardEvent): void {
  const tab = (event.target as HTMLElement).ownerDocument.activeElement?.closest<HTMLElement>('[role=tab]')?.dataset[
    'apartePart'
  ];
  if (tab && tab !== p.value) p.onValue(tab);
}
</script>

<template>
  <VTabs
    :model-value="value"
    density="compact"
    color="primary"
    :aria-label="label"
    @keydown="follow"
    @update:model-value="$event !== value && onValue($event as string)"
  >
    <VTab
      v-for="tab in items"
      :id="tab.tabId"
      :key="tab.id"
      :value="tab.id"
      :disabled="tab.disabled"
      :append-icon="tab.done ? '$complete' : undefined"
      :aria-controls="tab.panelId"
      :data-aparte-part="tab.id"
      ><span
        >{{ tab.label }}<span v-if="tab.done && doneLabel" class="d-sr-only">, {{ doneLabel }}</span></span
      ></VTab
    >
  </VTabs>
</template>
