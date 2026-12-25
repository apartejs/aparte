<script setup lang="ts">
// The menu of a button, which is what the slot holds, or of a point of the page.
import { computed } from 'vue'
import type { MenuBody, Point } from '@aparte/core/kit'
import { LoaderCircle } from '@lucide/vue'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import Entries from './Entries.vue'
import Exit from './Exit.vue'
import { onEscape } from './look'

const p = defineProps<{ menu: MenuBody; at?: Point | null; label?: string }>()
const leave = onEscape(() => {
  if (p.menu.open) p.menu.onOpenChange(false, 'escape')
})
/** Reka says that it closes, and not why. */
let cause: 'outside' | 'other' = 'other'
const change = (open: boolean) => {
  p.menu.onOpenChange(open, open ? 'trigger' : cause)
  cause = 'other'
}
// Without a button there is always a point: Reka does not see a `reference` that comes with the opening.
const point = computed(() =>
  p.at === undefined
    ? undefined
    : { getBoundingClientRect: () => new DOMRect(p.at?.x, p.at?.y, 0, 0) },
)
</script>

<template>
  <DropdownMenu
    :modal="false"
    :open="menu.open"
    @update:open="change"
  >
    <DropdownMenuTrigger v-if="$slots.default" as-child><slot /></DropdownMenuTrigger>
    <DropdownMenuContent
      align="start"
      class="w-auto min-w-44"
      :reference="point"
      :aria-label="label"
      :aria-labelledby="label ? '' : undefined"
      @keydown.esc="leave"
      @pointer-down-outside="cause = 'outside'"
      @close-auto-focus="point && $event.preventDefault()"
    >
      <Entries
        v-if="menu.entries"
        :entries="menu.entries"
        :act="(id) => menu.onAct(id)"
        :leave="leave"
      />
      <div
        v-else
        role="status"
        class="flex items-center gap-1.5 px-1.5 py-1 text-sm text-muted-foreground"
      >
        <LoaderCircle aria-hidden="true" class="size-4 animate-spin" />{{ menu.loadingLabel }}
      </div>
      <Exit :open="menu.open" :on-closed="() => menu.onClosed()" />
    </DropdownMenuContent>
  </DropdownMenu>
</template>
