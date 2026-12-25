<script setup lang="ts">
import type { KitProps } from '@aparte/vue/kit';
import Act from './Act.vue';
import MenuSurface from './MenuSurface.vue';

defineProps<KitProps['menu']>();
</script>

<template>
  <MenuSurface :menu="$props as KitProps['menu']" :label="label" :at="at">
    <template v-if="trigger" #trigger="{ props: opens }"
      ><Act v-bind="{ ...opens, ...trigger }" :opened="open" data-aparte-part="trigger"
    /></template>
  </MenuSurface>
</template>
