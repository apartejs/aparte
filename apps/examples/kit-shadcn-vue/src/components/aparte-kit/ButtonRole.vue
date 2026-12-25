<script setup lang="ts">
import type { KitProps } from '@aparte/vue/kit'
import Act from './Act.vue'
import Level from './Level.vue'

const p = defineProps<KitProps['button']>()
</script>

<template>
  <Level
    ><Act
      v-bind="{
        label,
        description,
        badge,
        icon,
        iconOnly,
        tone,
        emphasis,
        size,
        shape,
        disabled,
        pressed,
        expanded,
        keys,
      }"
      :act="() => p.onAct()"
      data-aparte-part="root"
  /></Level>
</template>
