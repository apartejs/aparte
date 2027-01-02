<script setup lang="ts">
import type { MenuEntry } from '@aparte/core/kit';
import { useRoleSlot } from '@aparte/vue/kit';
import { VDivider } from 'vuetify/components/VDivider';
import { VIcon } from 'vuetify/components/VIcon';
import { VKbd } from 'vuetify/components/VKbd';
import { VList, VListItem, VListSubheader } from 'vuetify/components/VList';
import { VMenu } from 'vuetify/components/VMenu';
import { mdiChevronRight } from '@mdi/js';
import { escape, ink, useGlyph } from './look';

defineProps<{ entries: readonly MenuEntry[] }>();
const emit = defineEmits<{ pick: [id: string]; close: [] }>();
const slot = useRoleSlot();
const glyph = useGlyph();
</script>

<template>
  <template v-for="(entry, n) in entries" :key="'id' in entry ? entry.id : n">
    <VDivider v-if="entry.kind === 'separator'" class="my-1" />
    <div v-else-if="entry.kind === 'group'" role="group" :aria-label="entry.label">
      <VListSubheader aria-hidden="true">{{ entry.label }}</VListSubheader>
      <Entries :entries="entry.entries" @pick="emit('pick', $event)" @close="emit('close')" />
    </div>
    <VMenu v-else-if="entry.kind === 'sub'" submenu :attach="slot.layer" :close-on-content-click="false">
      <template #activator="{ props: opens }">
        <VListItem
          v-bind="opens"
          role="menuitem"
          link
          :data-aparte-part="entry.id"
          :title="entry.label"
          :prepend-icon="glyph(entry.icon) as never"
          :append-icon="`svg:${mdiChevronRight}`"
        />
      </template>
      <VList
        min-width="180"
        role="menu"
        density="compact"
        :aria-label="entry.label"
        @keydown="escape($event, () => emit('close'))"
        ><Entries :entries="entry.entries" @pick="emit('pick', $event)" @close="emit('close')"
      /></VList>
    </VMenu>
    <VListItem
      v-else
      link
      :data-aparte-part="entry.id"
      :role="entry.checked === null ? 'menuitem' : 'menuitemcheckbox'"
      :aria-checked="entry.checked ?? undefined"
      :disabled="entry.disabled"
      :aria-disabled="entry.disabled || undefined"
      :title="entry.label"
      :subtitle="entry.description ?? undefined"
      :base-color="ink(entry.tone)"
      :prepend-icon="glyph(entry.icon) as never"
      :append-icon="entry.checked && !entry.keys ? '$complete' : undefined"
      :aria-keyshortcuts="entry.keys ?? undefined"
      @click="emit('pick', entry.id)"
    >
      <template v-if="entry.keys" #append>
        <VKbd class="ms-4 text-no-wrap text-medium-emphasis" aria-hidden="true">{{ entry.keys }}</VKbd>
        <VIcon v-if="entry.checked" class="ms-2" icon="$complete" />
      </template>
    </VListItem>
  </template>
</template>
