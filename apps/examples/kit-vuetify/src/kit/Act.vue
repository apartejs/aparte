<script setup lang="ts">
/** A `VBtn`, and its `VTooltip` when only its icon is seen: the button of every role. */
import { computed } from 'vue';
import type { Emphasis, IconName, Size, Tone } from '@aparte/core/kit';
import { useRoleSlot } from '@aparte/vue/kit';
import { VBtn } from 'vuetify/components/VBtn';
import { VIcon } from 'vuetify/components/VIcon';
import { VTooltip } from 'vuetify/components/VTooltip';
import { color, ink, size as sizes, useGlyph, variant } from './look';

const p = withDefaults(
  defineProps<{
    label: string;
    icon?: IconName | null;
    iconOnly?: boolean;
    tone?: Tone;
    emphasis?: Emphasis;
    size?: Size;
    pressed?: boolean | null;
    opened?: boolean;
  }>(),
  { icon: null, tone: 'neutral', emphasis: 'quiet', size: 'md', pressed: null },
);
const slot = useRoleSlot();
const glyph = useGlyph();
const picture = computed(() => glyph(p.icon));
</script>

<template>
  <VBtn
    :aria-label="iconOnly ? label : undefined"
    :aria-pressed="pressed ?? undefined"
    :active="pressed === true"
    :active-color="pressed ? 'primary' : undefined"
    :icon="iconOnly"
    :variant="variant[emphasis]"
    :color="emphasis === 'quiet' ? ink(tone) : color(tone, emphasis)"
    :size="sizes[size]"
    :density="iconOnly ? 'comfortable' : 'default'"
    :prepend-icon="iconOnly ? undefined : (picture as never)"
  >
    <VIcon v-if="iconOnly" :icon="picture as never" /><slot v-else>{{ label }}</slot>
    <VTooltip v-if="iconOnly && !opened" activator="parent" location="bottom" :attach="slot.layer" :text="label" />
  </VBtn>
</template>
