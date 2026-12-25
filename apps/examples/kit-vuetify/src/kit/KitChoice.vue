<script setup lang="ts">
import type { KitProps } from '@aparte/vue/kit';
import { VCheckbox } from 'vuetify/components/VCheckbox';
import { VChip } from 'vuetify/components/VChip';
import { VInput } from 'vuetify/components/VInput';
import { VKbd } from 'vuetify/components/VKbd';
import { VLabel } from 'vuetify/components/VLabel';
import { VRadio } from 'vuetify/components/VRadio';
import { VRadioGroup } from 'vuetify/components/VRadioGroup';

defineProps<KitProps['choice']>();
</script>

<template>
  <VInput
    v-if="multiple"
    role="group"
    :aria-label="label"
    :error-messages="error ? [error] : []"
    :hide-details="!error"
    :disabled="disabled"
  >
    <div class="flex-grow-1">
      <VLabel v-if="!hideLabel" aria-hidden="true">{{ label }}</VLabel>
      <VCheckbox
        v-for="option in options"
        :key="option.value"
        :data-aparte-part="option.value"
        :value="option.value"
        color="primary"
        density="comfortable"
        hide-details
        :disabled="option.disabled || disabled"
        :aria-keyshortcuts="option.keys ?? undefined"
        :model-value="[...value]"
        @update:model-value="
          onValue(options.map((o) => o.value).filter((v) => ($event as unknown as string[]).includes(v)))
        "
      >
        <template #label
          ><span class="kit-words"
            ><span>{{ option.label }} <VChip v-if="option.badge" size="x-small" :text="option.badge" /></span
            ><span v-if="option.description" class="text-body-small text-medium-emphasis">{{
              option.description
            }}</span></span
          ><VKbd v-if="option.keys" class="ms-2 align-self-center" aria-hidden="true">{{ option.keys }}</VKbd></template
        >
      </VCheckbox>
    </div>
  </VInput>
  <VRadioGroup
    v-else
    :label="hideLabel ? undefined : label"
    :aria-label="label"
    color="primary"
    density="comfortable"
    :disabled="disabled"
    :error-messages="error ? [error] : []"
    :hide-details="!error"
    :model-value="value[0] ?? null"
    @update:model-value="onValue([$event as string])"
  >
    <VRadio
      v-for="option in options"
      :key="option.value"
      :data-aparte-part="option.value"
      :value="option.value"
      :disabled="option.disabled || disabled"
      :aria-keyshortcuts="option.keys ?? undefined"
    >
      <template #label
        ><span class="kit-words"
          ><span>{{ option.label }} <VChip v-if="option.badge" size="x-small" :text="option.badge" /></span
          ><span v-if="option.description" class="text-body-small text-medium-emphasis">{{
            option.description
          }}</span></span
        ><VKbd v-if="option.keys" class="ms-2 align-self-center" aria-hidden="true">{{ option.keys }}</VKbd></template
      >
    </VRadio>
  </VRadioGroup>
</template>
