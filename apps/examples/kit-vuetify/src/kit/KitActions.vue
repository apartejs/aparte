<script setup lang="ts">
/** Vuetify has no row of buttons with one tab stop: the arrows are written here. */
import { computed, ref } from 'vue';
import { useRoleSlot, type KitProps } from '@aparte/vue/kit';
import Act from './Act.vue';
import MenuSurface from './MenuSurface.vue';
import { told } from './look';

const p = defineProps<KitProps['actions']>();
const slot = useRoleSlot();
const last = ref('');
const stop = computed(
  () => (p.items.find((i) => i.id === last.value && !i.disabled) ?? p.items.find((i) => !i.disabled))?.id,
);
function arrows(event: KeyboardEvent): void {
  const all = [
    ...(event.currentTarget as HTMLElement).querySelectorAll<HTMLButtonElement>('[data-aparte-part]:not(:disabled)'),
  ];
  const at = all.findIndex((el) => el.contains(event.target as Node));
  const step = slot.dir === 'rtl' ? -1 : 1;
  const to = { ArrowRight: at + step, ArrowLeft: at - step, Home: 0, End: -1 }[event.key];
  if (at < 0 || to === undefined) return;
  event.preventDefault();
  all.at(to % all.length)?.focus();
}
</script>

<template>
  <div role="toolbar" class="d-inline-flex align-center" :aria-label="label" @keydown="arrows">
    <template v-for="item in items" :key="item.id">
      <MenuSurface v-if="item.menu" :menu="item.menu" :label="item.label">
        <template #trigger="{ props: opens }">
          <Act
            v-bind="{ ...opens, ...told(item), size }"
            :opened="item.menu.open"
            :data-aparte-part="item.id"
            :tabindex="item.id === stop ? 0 : -1"
            @focus="last = item.id"
          />
        </template>
      </MenuSurface>
      <Act
        v-else
        v-bind="{ ...told(item), size }"
        :data-aparte-part="item.id"
        :tabindex="item.id === stop ? 0 : -1"
        @focus="last = item.id"
        @click="onAct(item.id)"
      />
    </template>
  </div>
</template>
