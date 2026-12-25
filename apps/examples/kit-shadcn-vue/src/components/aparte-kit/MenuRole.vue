<script setup lang="ts">
import type { KitProps } from '@aparte/vue/kit'
import Act from './Act.vue'
import Level from './Level.vue'
import MenuRoot from './MenuRoot.vue'

const p = defineProps<KitProps['menu']>()
</script>

<template>
  <Level>
    <MenuRoot v-if="trigger" :menu="p"
      ><Act v-bind="trigger" data-aparte-part="trigger"
    /></MenuRoot>
    <MenuRoot v-else :menu="p" :at="at" :label="label" />
  </Level>
</template>
