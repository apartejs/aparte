<script setup lang="ts">
import { computed, useId } from 'vue'
import type { KitProps } from '@aparte/vue/kit'
import { Field, FieldDescription, FieldError, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'

const p = defineProps<KitProps['field']>()
const id = useId()
/** A key nobody listens to goes on: a dialog around the field closes, a form sends. */
const press = (e: KeyboardEvent) => {
  const answer = e.isComposing
    ? null
    : e.key === 'Enter'
      ? p.onEnter
      : e.key === 'Escape'
        ? p.onEscape
        : null
  if (!answer) return
  e.preventDefault()
  if (e.key === 'Escape') e.stopPropagation()
  answer()
}
const same = computed(() => ({
  id,
  modelValue: p.value,
  placeholder: p.placeholder ?? undefined,
  disabled: p.disabled,
  maxlength: p.maxLength ?? undefined,
  'aria-invalid': !!p.error || undefined,
  'aria-label': p.hideLabel ? p.label : undefined,
  'aria-describedby':
    [p.help && `${id}h`, p.error && `${id}e`].filter(Boolean).join(' ') || undefined,
}))
</script>

<template>
  <Field :data-invalid="!!error || undefined" :data-disabled="disabled || undefined">
    <FieldLabel v-if="!hideLabel" :for="id">{{ label }}</FieldLabel>
    <component
      :is="multiline ? Textarea : Input"
      v-bind="same"
      :type="multiline ? undefined : 'text'"
      data-aparte-part="input"
      @update:model-value="onValue(String($event))"
      @keydown="press"
      @blur="onLeave()"
    />
    <FieldDescription v-if="help" :id="`${id}h`">{{ help }}</FieldDescription>
    <FieldError v-if="error" :id="`${id}e`">{{ error }}</FieldError>
  </Field>
</template>
