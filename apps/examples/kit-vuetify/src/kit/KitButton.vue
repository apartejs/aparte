<script setup lang="ts">
import { useId } from 'vue';
import type { KitProps } from '@aparte/vue/kit';
import { VChip } from 'vuetify/components/VChip';
import { VKbd } from 'vuetify/components/VKbd';
import Act from './Act.vue';

defineProps<KitProps['button']>();
const about = useId();
</script>

<template>
  <Act
    data-aparte-part="root"
    v-bind="{ label, icon, iconOnly, tone, emphasis, size, pressed }"
    :disabled="disabled"
    :block="shape === 'block'"
    :rounded="shape === 'round' ? 'pill' : undefined"
    :class="{ 'kit-block': shape === 'block', 'kit-long': shape === 'round' && !iconOnly }"
    :aria-expanded="expanded ?? undefined"
    :aria-describedby="description ? about : undefined"
    :aria-keyshortcuts="keys ?? undefined"
    @click="onAct"
  >
    <span class="kit-words">
      <span>{{ label }} <VChip v-if="badge" size="x-small" :text="badge" /></span>
      <span v-if="description" :id="about" class="text-body-small text-medium-emphasis" aria-hidden="true">{{
        description
      }}</span>
    </span>
    <VKbd v-if="keys" class="ms-auto align-self-center" aria-hidden="true">{{ keys }}</VKbd>
  </Act>
</template>
