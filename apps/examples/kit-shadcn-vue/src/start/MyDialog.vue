<script setup lang="ts">
import { nextTick, useId, useTemplateRef, watch } from 'vue'
import { useRoleSlot, type KitProps } from '@aparte/vue/kit'

const p = defineProps<KitProps['dialog']>()
const id = useId()
const { layer } = useRoleSlot() // above the page, in the chat's colours: your dialog goes there too
const box = useTemplateRef<HTMLDialogElement>('box')
watch(() => p.open, async (open, was) => {
  await nextTick()
  if (open) {
    box.value!.showModal()
    // A question gives the focus to the answer that changes nothing.
    const safe = p.actions.find((a) => a.safe)
    if (safe) box.value!.querySelector<HTMLElement>(`[data-aparte-part="${CSS.escape(safe.id)}"]`)?.focus()
  } else if (was) p.onClosed() // it has left the page: with an exit animation, say it once that is over
}, { immediate: true })
const leave = (e: KeyboardEvent) => {
  if (e.defaultPrevented || e.isComposing) return
  e.preventDefault()
  e.stopPropagation() // or a dialog of your app around the chat closes on the same press
  p.onOpenChange(false, 'escape')
}
</script>

<template>
  <Teleport :to="layer">
    <!-- ← your Dialog -->
    <dialog
      v-if="open"
      ref="box"
      :class="`my-dialog my-dialog--${size}`"
      :role="kind === 'alert' ? 'alertdialog' : 'dialog'"
      :aria-labelledby="id"
      :aria-describedby="description ? `${id}d` : undefined"
      @keydown.esc="leave"
    >
      <h2 :id="id">{{ title }}</h2>
      <p v-if="description" :id="`${id}d`">{{ description }}</p>
      <component :is="content" v-if="content" />
      <!-- ← your Button -->
      <button
        v-for="a in actions"
        :key="a.id"
        :class="`my-button my-button--${a.emphasis} my-button--${a.tone}`"
        type="button"
        :data-aparte-part="a.id"
        :disabled="a.disabled"
        @click="onAct(a.id)"
      >
        {{ a.label }}
      </button>
      <button v-if="kind === 'dialog'" type="button" data-aparte-part="close" :aria-label="closeLabel" @click="onOpenChange(false, 'close')">×</button>
    </dialog>
  </Teleport>
</template>
