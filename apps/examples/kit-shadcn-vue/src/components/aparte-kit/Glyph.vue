<script setup lang="ts">
import { useRoleSlot } from '@aparte/vue/kit'
import { icons } from './icons'

defineProps<{ name: string | null }>()
const slot = useRoleSlot()
</script>

<template>
  <component
    :is="icons[name]"
    v-if="name && icons[name]"
    aria-hidden="true"
    :class="name === 'loading' && 'animate-spin'"
  />
  <span
    v-else-if="name"
    aria-hidden="true"
    class="contents [&_svg]:size-4"
    v-html="slot.icon(name)"
  />
</template>
