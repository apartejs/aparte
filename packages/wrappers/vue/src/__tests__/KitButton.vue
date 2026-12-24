<script setup lang="ts">
// Written as the docs say: Vue's own compiler reads the type of the props.
import { inject, ref, type Ref } from 'vue';
import { useRoleSlot, type KitProps } from '../kit';

const props = defineProps<KitProps['button']>();
const theme = inject<Ref<string>>('theme', ref('no app around'));
const slot = useRoleSlot();
const said = (): string => {
  if (props.label === 'Bad') throw new Error('no');
  return `${props.label}, ${theme.value}`;
};
</script>

<template>
  <button data-aparte-part="root" data-kit="button" :data-dir="slot.dir" :disabled="disabled" @click="onAct">{{ said() }}</button>
</template>
