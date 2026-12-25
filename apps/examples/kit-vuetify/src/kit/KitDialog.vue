<script setup lang="ts">
import { useId, useTemplateRef, watch } from 'vue';
import { useRoleSlot, type KitProps } from '@aparte/vue/kit';
import { VCard, VCardActions, VCardText, VCardTitle } from 'vuetify/components/VCard';
import { VDialog } from 'vuetify/components/VDialog';
import Act from './Act.vue';
import { cutExit, escape, focusSoon } from './look';

const p = defineProps<KitProps['dialog']>();
const slot = useRoleSlot();
const id = useId();
const WIDTH = { sm: 400, md: 560, lg: 800 } as const;
const frame = useTemplateRef<{ contentEl?: HTMLElement }>('frame');
/** At once, not after Vuetify's entrance; in a question, on the answer that changes nothing. */
function enter(): void {
  const safe = p.kind === 'alert' && p.actions.find((action) => action.safe);
  focusSoon(() =>
    p.open
      ? safe
        ? frame.value?.contentEl?.querySelector<HTMLElement>(`[data-aparte-part="${CSS.escape(safe.id)}"]`)
        : frame.value?.contentEl
      : null,
  );
}
watch(
  () => p.open,
  (open) => {
    if (open) enter();
  },
  { immediate: true, flush: 'post' },
);
function act(id: string): void {
  p.onAct(id);
  cutExit(slot.layer, () => p.open);
}
/** A click beside: a question stays, it must be answered, and it has the focus again. */
function beside(): void {
  if (p.kind === 'dialog') p.onOpenChange(false, 'outside');
  else enter();
}
/** Vuetify tells that click a moment later, with the focus already on the page: a press around a question takes none. */
function hold(event: MouseEvent): void {
  if (p.kind === 'alert' && !frame.value?.contentEl?.contains(event.target as Node)) event.preventDefault();
}
</script>

<template>
  <!-- `persistent`: it is asked to close here, with the reason. The role on the card's box: Vuetify's own is as wide as the screen. -->
  <VDialog
    ref="frame"
    :model-value="open"
    :attach="slot.layer"
    :max-width="WIDTH[size]"
    scrollable
    persistent
    no-click-animation
    :role="undefined"
    :aria-modal="undefined"
    :content-props="{
      role: kind === 'alert' ? 'alertdialog' : 'dialog',
      'aria-modal': 'true',
      'aria-labelledby': `${id}-title`,
      'aria-describedby': description ? `${id}-text` : undefined,
    }"
    @keydown="escape($event, () => onOpenChange(false, 'escape'))"
    @mousedown="hold"
    @click:outside="beside"
    @after-leave="onClosed()"
  >
    <VCard>
      <VCardTitle class="d-flex align-center px-6 pt-5 pb-2">
        <span :id="`${id}-title`" class="flex-grow-1 text-wrap">{{ title }}</span>
        <Act
          v-if="kind === 'dialog'"
          data-aparte-part="close"
          :label="closeLabel"
          icon="close"
          icon-only
          @click="onOpenChange(false, 'close')"
        />
      </VCardTitle>
      <VCardText v-if="description || content" class="px-6 py-2">
        <p v-if="description" :id="`${id}-text`" class="text-medium-emphasis">{{ description }}</p>
        <component :is="content" v-if="content" />
      </VCardText>
      <VCardActions v-if="actions.length" class="justify-end px-6 pb-5">
        <Act
          v-for="action in actions"
          :key="action.id"
          :data-aparte-part="action.id"
          v-bind="{ label: action.label, tone: action.tone, emphasis: action.emphasis }"
          :disabled="action.disabled"
          @click="act(action.id)"
        />
      </VCardActions>
    </VCard>
  </VDialog>
</template>
