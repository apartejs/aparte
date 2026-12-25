<script setup lang="ts">
import { ref, useId, watch } from 'vue'
import type { KitProps } from '@aparte/vue/kit'

const p = defineProps<KitProps['field']>()
const id = useId()
/** Holds what is typed, and takes what the chat writes. */
const text = ref(p.value)
watch(() => p.value, (next) => { text.value = next })
const type = (e: Event) => {
  text.value = (e.target as HTMLInputElement).value
  p.onValue(text.value)
}
/** A key nobody listens to goes on: a dialog around the field closes, a form sends. */
const press = (e: KeyboardEvent) => {
  const answer = e.isComposing ? null : e.key === 'Enter' ? p.onEnter : e.key === 'Escape' ? p.onEscape : null
  if (!answer) return
  e.preventDefault()
  if (e.key === 'Escape') e.stopPropagation()
  answer()
}
</script>

<template>
  <div class="my-field">
    <label v-if="!hideLabel" :for="id">{{ label }}</label>
    <!-- ← your Textarea, your Input -->
    <component
      :is="multiline ? 'textarea' : 'input'"
      :id="id"
      class="my-input"
      data-aparte-part="input"
      :value="text"
      :placeholder="placeholder ?? undefined"
      :disabled="disabled"
      :maxlength="maxLength ?? undefined"
      :aria-label="hideLabel ? label : undefined"
      :aria-invalid="!!error || undefined"
      :aria-describedby="[help && `${id}h`, error && `${id}e`].filter(Boolean).join(' ') || undefined"
      @input="type"
      @keydown="press"
      @blur="onLeave()"
    />
    <small v-if="help" :id="`${id}h`">{{ help }}</small>
    <small v-if="error" :id="`${id}e`">{{ error }}</small>
  </div>
</template>
