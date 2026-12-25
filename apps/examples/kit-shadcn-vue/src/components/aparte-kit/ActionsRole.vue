<script setup lang="ts">
import { ToolbarButton, ToolbarRoot } from 'reka-ui'
import type { ActionItem } from '@aparte/core/kit'
import type { KitProps } from '@aparte/vue/kit'
import Act from './Act.vue'
import Level from './Level.vue'
import MenuRoot from './MenuRoot.vue'

defineProps<KitProps['actions']>()
const face = ({ label, icon, iconOnly, tone, pressed, disabled }: ActionItem) => ({
  label,
  icon,
  iconOnly,
  tone,
  pressed,
  disabled,
})
</script>

<template>
  <Level>
    <ToolbarRoot loop :aria-label="label" class="flex items-center gap-0.5">
      <template v-for="i in items" :key="i.id">
        <MenuRoot v-if="i.menu" :menu="i.menu">
          <ToolbarButton as-child :disabled="i.disabled"
            ><Act v-bind="face(i)" :size="size" :data-aparte-part="i.id"
          /></ToolbarButton>
        </MenuRoot>
        <ToolbarButton v-else as-child :disabled="i.disabled"
          ><Act v-bind="face(i)" tip :size="size" :act="() => onAct(i.id)" :data-aparte-part="i.id"
        /></ToolbarButton>
      </template>
    </ToolbarRoot>
  </Level>
</template>
