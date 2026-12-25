<script setup lang="ts">
import { computed } from 'vue'
import type { KitProps } from '@aparte/vue/kit'
import * as A from '@/components/ui/alert-dialog'
import * as D from '@/components/ui/dialog'
import Act from './Act.vue'
import Exit from './Exit.vue'
import Level from './Level.vue'

const p = defineProps<KitProps['dialog']>()
const C = computed(() =>
  p.kind === 'alert'
    ? {
        Root: A.AlertDialog,
        Content: A.AlertDialogContent,
        Header: A.AlertDialogHeader,
        Title: A.AlertDialogTitle,
        Text: A.AlertDialogDescription,
        Footer: A.AlertDialogFooter,
      }
    : {
        Root: D.Dialog,
        Content: D.DialogContent,
        Header: D.DialogHeader,
        Title: D.DialogTitle,
        Text: D.DialogDescription,
        Footer: D.DialogFooter,
      },
)
const width = computed(() => ({ sm: '', md: 'sm:max-w-md', lg: 'sm:max-w-3xl' })[p.size])
/** The focus of a question is on the answer that changes nothing. */
const first = (e: Event) => {
  const safe = p.kind === 'alert' && p.actions.find((a) => a.safe)
  if (!safe) return
  e.preventDefault()
  ;(e.target as Element)
    .querySelector<HTMLElement>(`[data-aparte-part="${CSS.escape(safe.id)}"]`)
    ?.focus()
}
// Reka hears Escape on the window, after whoever listens on the page: it stops here.
const leave = (e: Event) => {
  e.preventDefault()
  e.stopPropagation()
  if (p.open) p.onOpenChange(false, 'escape')
}
const more = computed(() => ({
  ...(p.kind === 'dialog' && { showCloseButton: false }),
  ...(!p.description && { 'aria-describedby': undefined }),
}))
</script>

<template>
  <Level>
    <component :is="C.Root" :open="open" @update:open="onOpenChange($event, 'other')">
      <component
        :is="C.Content"
        :class="width"
        v-bind="more"
        @open-auto-focus="first"
        @keydown.esc="leave"
      >
        <component :is="C.Header">
          <component :is="C.Title">{{ title }}</component>
          <component :is="C.Text" v-if="description">{{ description }}</component>
        </component>
        <component :is="content" v-if="content" />
        <component :is="C.Footer" v-if="actions.length">
          <Act
            v-for="a in actions"
            :key="a.id"
            :label="a.label"
            :tone="a.tone"
            :emphasis="kind === 'alert' && a.emphasis === 'quiet' ? 'soft' : a.emphasis"
            :disabled="a.disabled"
            size="md"
            :act="() => onAct(a.id)"
            :data-aparte-part="a.id"
          />
        </component>
        <Act
          v-if="kind === 'dialog'"
          class="absolute end-2 top-2"
          icon="close"
          icon-only
          :label="closeLabel"
          :act="() => onOpenChange(false, 'close')"
          data-aparte-part="close"
        />
        <Exit :open="open" :on-closed="() => onClosed()" />
      </component>
    </component>
  </Level>
</template>
