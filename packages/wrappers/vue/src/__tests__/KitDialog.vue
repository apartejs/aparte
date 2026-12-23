<script setup lang="ts">
import { inject, ref, type Ref } from 'vue';
import type { KitProps } from '../kit';

defineProps<KitProps['dialog']>();
const theme = inject<Ref<string>>('theme', ref('no app around'));
</script>

<template>
  <div role="dialog" data-kit="dialog" :aria-label="title" :hidden="!open">{{ title }}, {{ theme }}<component :is="content" v-if="content" /></div>
</template>
