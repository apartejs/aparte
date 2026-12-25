<script setup lang="ts">
// The button of every role: your Button. An icon alone says its name in a `title`, or in your Tooltip with `tip`.
import { computed, useId } from 'vue'
import type { Emphasis, IconName, Size, Tone } from '@aparte/core/kit'
import { Button } from '@/components/ui/button'
import Glyph from './Glyph.vue'
import Hint from './Hint.vue'
import { look, reddened, sized, there } from './look'

defineOptions({ inheritAttrs: false })
const p = withDefaults(
  defineProps<{
    label: string
    icon?: IconName | null
    iconOnly?: boolean
    tone?: Tone
    emphasis?: Emphasis
    size?: Size
    shape?: 'auto' | 'round' | 'block'
    disabled?: boolean
    pressed?: boolean | null
    expanded?: boolean | null
    description?: string | null
    badge?: string | null
    keys?: string | null
    act?: () => void
    /** For a row of buttons. On what opens a menu, the tooltip would come back with the focus, over the menu's own key. */
    tip?: boolean
  }>(),
  {
    icon: null,
    tone: 'neutral',
    emphasis: 'quiet',
    size: 'sm',
    shape: 'auto',
    pressed: null,
    expanded: null,
    description: null,
    badge: null,
    keys: null,
  },
)
const id = useId()
const bare = computed(() => p.iconOnly && !!p.icon)
const said = computed(() =>
  there({
    'aria-label': bare.value
      ? p.label
      : p.description
        ? [p.label, p.badge].filter(Boolean).join(' ')
        : null,
    'aria-describedby': !bare.value && p.description ? id : null,
    'aria-pressed': p.pressed,
    'aria-expanded': p.expanded,
    'aria-keyshortcuts': p.keys,
    title: bare.value && !p.tip ? p.label : null,
  }),
)
const wears = computed(() => [
  'aria-pressed:bg-muted',
  p.shape === 'round' && 'rounded-full',
  p.shape === 'block' && 'w-full justify-start',
  (p.description || p.shape === 'block') && 'h-auto py-1.5 text-start whitespace-normal',
  reddened(p.tone, p.emphasis),
])
</script>

<template>
  <Hint :label="bare && tip ? label : null">
    <Button
      type="button"
      v-bind="{ ...$attrs, ...said }"
      :variant="look(tone, emphasis)"
      :size="sized(size, bare)"
      :class="wears"
      :disabled="disabled"
      @click="act?.()"
    >
      <Glyph :name="icon" />
      <template v-if="!bare">
        <span :class="description && 'flex flex-col'">
          <span
            >{{ label
            }}<template v-if="badge"
              >{{ ' '
              }}<span class="rounded-full border px-1.5 text-xs font-normal">{{
                badge
              }}</span></template
            ></span
          >
          <span v-if="description" :id="id" class="font-normal text-muted-foreground">{{
            description
          }}</span>
        </span>
        <kbd v-if="keys" aria-hidden="true" class="ms-auto text-xs text-muted-foreground">{{
          keys
        }}</kbd>
      </template>
    </Button>
  </Hint>
</template>
