<script setup lang="ts">
import { Check } from '@lucide/vue'
import type { TabItem } from '@aparte/core/kit'
import type { KitProps } from '@aparte/vue/kit'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import Level from './Level.vue'

defineProps<KitProps['tabs']>()
/** The panels are the chat's. Reka works out ids of its own after these: they are written on the element. */
const link = (el: HTMLElement, { value }: { value: TabItem }) => {
  el.id = value.tabId
  el.setAttribute('aria-controls', value.panelId)
}
const vPanel = { mounted: link, updated: link }
</script>

<template>
  <Level>
    <Tabs :model-value="value" @update:model-value="onValue(String($event))">
      <TabsList :aria-label="label">
        <TabsTrigger
          v-for="i in items"
          :key="i.id"
          v-panel="i"
          :value="i.id"
          :disabled="i.disabled"
          :data-aparte-part="i.id"
          ><Check v-if="i.done" aria-hidden="true" />{{ i.label
          }}<span v-if="i.done && doneLabel" class="sr-only">, {{ doneLabel }}</span></TabsTrigger
        >
      </TabsList>
    </Tabs>
  </Level>
</template>
