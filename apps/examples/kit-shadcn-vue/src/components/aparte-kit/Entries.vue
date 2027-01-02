<script setup lang="ts">
import type { MenuEntry, MenuItem } from '@aparte/core/kit'
import {
  DropdownMenuCheckboxItem,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
} from '@/components/ui/dropdown-menu'
import Glyph from './Glyph.vue'

const p = defineProps<{
  entries: readonly MenuEntry[]
  act(id: string): void
  leave(e: KeyboardEvent): void
}>()
const pick = (e: Event, i: MenuItem) => {
  if (i.keepOpen) e.preventDefault()
  p.act(i.id)
}
/** An entry to tick is another component of shadcn, with the same content. */
const state = (i: MenuItem) =>
  i.checked === null
    ? { variant: i.tone === 'danger' ? 'destructive' : 'default' }
    : { modelValue: i.checked }
</script>

<template>
  <template v-for="(e, n) in entries" :key="'id' in e ? e.id : n">
    <DropdownMenuSeparator v-if="e.kind === 'separator'" />
    <DropdownMenuGroup v-else-if="e.kind === 'group'">
      <DropdownMenuLabel>{{ e.label }}</DropdownMenuLabel>
      <Entries :entries="e.entries" :act="act" :leave="leave" />
    </DropdownMenuGroup>
    <DropdownMenuSub v-else-if="e.kind === 'sub'">
      <DropdownMenuSubTrigger :data-aparte-part="e.id"
        ><Glyph :name="e.icon" />{{ e.label }}</DropdownMenuSubTrigger
      >
      <DropdownMenuSubContent @keydown.esc="leave"
        ><Entries :entries="e.entries" :act="act" :leave="leave"
      /></DropdownMenuSubContent>
    </DropdownMenuSub>
    <component
      :is="e.checked === null ? DropdownMenuItem : DropdownMenuCheckboxItem"
      v-else
      v-bind="state(e)"
      :data-aparte-part="e.id"
      :disabled="e.disabled"
      :aria-keyshortcuts="e.keys ?? undefined"
      @select="pick($event, e)"
    >
      <Glyph :name="e.icon" />
      <span class="flex flex-col"
        ><span>{{ e.label }}</span
        ><span v-if="e.description" class="text-xs text-muted-foreground">{{
          e.description
        }}</span></span
      >
      <DropdownMenuShortcut
        v-if="e.keys"
        aria-hidden="true"
        class="whitespace-nowrap"
        >{{ e.keys }}</DropdownMenuShortcut
      >
    </component>
  </template>
</template>
