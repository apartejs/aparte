<script setup lang="ts">
import type { Component } from 'vue';
import type { KitProps } from '@aparte/vue/kit';
import { VTextField } from 'vuetify/components/VTextField';
import { VTextarea } from 'vuetify/components/VTextarea';
import { density } from './look';

const p = defineProps<KitProps['field']>();
// Which of the two never changes while a role is drawn. The cast: their two types are too deep for `vue-tsc`.
const input = (p.multiline ? VTextarea : VTextField) as Component;
function key(event: KeyboardEvent): void {
  if (event.isComposing) return;
  const act = event.key === 'Enter' && !event.shiftKey ? p.onEnter : event.key === 'Escape' ? p.onEscape : null;
  if (!act) return;
  event.preventDefault();
  if (event.key === 'Escape') event.stopPropagation();
  act();
}
</script>

<template>
  <component
    :is="input"
    data-aparte-part="input"
    variant="outlined"
    :density="density[size]"
    :rows="multiline ? 2 : undefined"
    :auto-grow="multiline || undefined"
    :label="hideLabel ? undefined : label"
    :aria-label="label"
    :hint="help ?? undefined"
    :persistent-hint="!!help"
    :error-messages="error ? [error] : []"
    :aria-invalid="!!error"
    :hide-details="help || error ? false : true"
    :placeholder="placeholder ?? undefined"
    :persistent-placeholder="!!placeholder"
    :maxlength="maxLength ?? undefined"
    :disabled="disabled"
    :model-value="value"
    @update:model-value="onValue($event ?? '')"
    @keydown="key"
    @blur="onLeave()"
  />
</template>
