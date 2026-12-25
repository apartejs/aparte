<script setup lang="ts">
// One choice: its box or its circle, in the slot, and its words.
import { computed } from 'vue'
import type { ChoiceOption } from '@aparte/core/kit'
import { Field, FieldContent, FieldDescription, FieldLabel } from '@/components/ui/field'

const p = defineProps<{ option: ChoiceOption; id: string; disabled: boolean }>()
const off = computed(() => p.disabled || p.option.disabled)
/** For the control. An object: written one by one, Vue would hand these names on in camel case. */
const same = computed(() => ({
  id: p.id,
  disabled: off.value,
  'data-aparte-part': p.option.value,
  'aria-describedby': p.option.description ? `${p.id}d` : undefined,
  'aria-keyshortcuts': p.option.keys ?? undefined,
}))
</script>

<template>
  <Field orientation="horizontal" :data-disabled="off || undefined">
    <slot v-bind="same" />
    <FieldContent>
      <!-- The label is the whole line, from the control to the end: a press on any of it answers. -->
      <FieldLabel :for="id" class="-ms-2 w-auto flex-col items-start gap-0.5 ps-2"
        ><span
          >{{ option.label
          }}<template v-if="option.badge"
            >{{ ' '
            }}<span class="rounded-full border px-1.5 text-xs font-normal">{{
              option.badge
            }}</span></template
          ></span
        ><!-- It describes the control, and is not in its name. --><FieldDescription
          v-if="option.description"
          :id="`${id}d`"
          aria-hidden="true"
          >{{ option.description }}</FieldDescription
        ></FieldLabel
      >
    </FieldContent>
    <kbd v-if="option.keys" aria-hidden="true" class="text-xs text-muted-foreground">{{
      option.keys
    }}</kbd>
  </Field>
</template>
