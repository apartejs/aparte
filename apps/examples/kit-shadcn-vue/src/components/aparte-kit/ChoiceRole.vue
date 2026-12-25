<script setup lang="ts">
import { useId } from 'vue'
import type { KitProps } from '@aparte/vue/kit'
import { Checkbox } from '@/components/ui/checkbox'
import { FieldError, FieldGroup, FieldLegend, FieldSet } from '@/components/ui/field'
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group'
import ChoiceLine from './ChoiceLine.vue'
import Level from './Level.vue'

const p = defineProps<KitProps['choice']>()
const id = useId()
const tick = (value: string, on: unknown) =>
  p.onValue(on ? [...p.value, value] : p.value.filter((v) => v !== value))
</script>

<template>
  <Level>
    <FieldSet :aria-describedby="error ? `${id}e` : undefined">
      <FieldLegend :id="id" variant="label" :class="hideLabel && 'sr-only'">{{
        label
      }}</FieldLegend>
      <FieldGroup v-if="multiple" data-slot="checkbox-group">
        <ChoiceLine
          v-for="(o, n) in options"
          :id="`${id}${n}`"
          :key="o.value"
          v-slot="same"
          :option="o"
          :disabled="disabled"
        >
          <Checkbox
            v-bind="same"
            :model-value="value.includes(o.value)"
            @update:model-value="tick(o.value, $event)"
          />
        </ChoiceLine>
      </FieldGroup>
      <RadioGroup
        v-else
        :aria-labelledby="id"
        :aria-invalid="!!error || undefined"
        :model-value="value[0] ?? ''"
        @update:model-value="onValue([String($event)])"
      >
        <ChoiceLine
          v-for="(o, n) in options"
          :id="`${id}${n}`"
          :key="o.value"
          v-slot="same"
          :option="o"
          :disabled="disabled"
        >
          <RadioGroupItem v-bind="same" :value="o.value" />
        </ChoiceLine>
      </RadioGroup>
      <FieldError v-if="error" :id="`${id}e`">{{ error }}</FieldError>
    </FieldSet>
  </Level>
</template>
