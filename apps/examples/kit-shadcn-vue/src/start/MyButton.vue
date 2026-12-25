<script setup lang="ts">
import { computed, useId } from 'vue'
import { useRoleSlot, type KitProps } from '@aparte/vue/kit'

const p = defineProps<KitProps['button']>()
const slot = useRoleSlot() // `icon(name)` is the chat's own icon; yours: a table from the name to your component
const id = useId()
const alone = computed(() => p.iconOnly && !!p.icon)
</script>

<template>
  <!-- ← your Button -->
  <button
    :class="`my-button my-button--${emphasis} my-button--${size} my-button--${tone}`"
    type="button"
    data-aparte-part="root"
    :disabled="disabled"
    :title="alone ? label : undefined"
    :aria-label="alone ? label : description ? [label, badge].filter(Boolean).join(' ') : undefined"
    :aria-describedby="description && !alone ? id : undefined"
    :aria-pressed="pressed ?? undefined"
    :aria-expanded="expanded ?? undefined"
    :aria-keyshortcuts="keys ?? undefined"
    @click="onAct()"
  >
    <span v-if="icon" aria-hidden="true" v-html="slot.icon(icon)" />
    <template v-if="!alone">
      {{ label }}
      <small v-if="badge">{{ badge }}</small>
      <kbd v-if="keys" aria-hidden="true">{{ keys }}</kbd>
      <small v-if="description" :id="id">{{ description }}</small>
    </template>
  </button>
</template>
