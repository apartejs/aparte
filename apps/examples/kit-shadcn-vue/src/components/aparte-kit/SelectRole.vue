<script setup lang="ts">
import { computed, ref } from 'vue'
import { ChevronDown, LoaderCircle, Search } from '@lucide/vue'
import { ListboxFilter } from 'reka-ui'
import { filterGroups } from '@aparte/core/kit'
import type { KitProps } from '@aparte/vue/kit'
import { Button } from '@/components/ui/button'
import { Command, CommandGroup, CommandItem, CommandList } from '@/components/ui/command'
import { InputGroup, InputGroupAddon } from '@/components/ui/input-group'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import Level from './Level.vue'
import { sized } from './look'

const p = defineProps<KitProps['select']>()
const open = ref(false)
const query = ref('')
// CommandInput does not search again when the list changes: a group that comes while somebody
// searches would stay hidden. aparté's own filter does.
const found = computed(() => filterGroups(p.groups, query.value))
const current = computed(
  () => p.groups.flatMap((g) => g.options).find((o) => o.value === p.value)?.label,
)
const show = (now: boolean) => {
  if (now) for (const g of p.groups) if (!g.open) p.onGroupOpen(g.id) // the list does not fold
  query.value = ''
  open.value = now
  p.onOpenChange(now)
}
// Reka hears Escape on the window, after whoever listens on the page: it stops here.
const leave = (e: Event) => {
  e.preventDefault()
  e.stopPropagation()
  if (open.value) show(false)
}
const choose = (value: string) => {
  p.onValue(value)
  show(false)
}
</script>

<template>
  <Level>
    <div class="flex w-fit flex-col gap-1.5">
      <span v-if="!hideLabel" aria-hidden="true" class="text-sm font-medium">{{ label }}</span>
      <Popover v-if="search" :open="open" @update:open="show">
        <PopoverTrigger as-child>
          <Button
            type="button"
            :variant="emphasis === 'quiet' ? 'ghost' : 'outline'"
            :size="sized(size, false)"
            role="combobox"
            :aria-expanded="open"
            :aria-label="label"
            :disabled="disabled"
            data-aparte-part="trigger"
            >{{ current ?? placeholder
            }}<ChevronDown aria-hidden="true" class="text-muted-foreground"
          /></Button>
        </PopoverTrigger>
        <PopoverContent
          align="start"
          class="w-auto min-w-56 p-0"
          :aria-label="label"
          @keydown.esc="leave"
        >
          <Command :model-value="value ?? ''">
            <div class="p-1 pb-0">
              <InputGroup class="h-8! rounded-lg! border-input/30 bg-input/30 shadow-none!">
                <ListboxFilter
                  v-model="query"
                  auto-focus
                  data-slot="input-group-control"
                  class="w-full text-sm outline-hidden"
                  :placeholder="search.placeholder"
                  :aria-label="search.placeholder"
                />
                <InputGroupAddon><Search class="size-4 shrink-0 opacity-50" /></InputGroupAddon>
              </InputGroup>
            </div>
            <CommandList :aria-label="label">
              <div v-if="!found.length" role="status" class="py-6 text-center text-sm">
                {{ search.empty }}
              </div>
              <CommandGroup v-for="g in found" :key="g.id" :heading="g.label ?? undefined">
                <CommandItem
                  v-for="o in g.options"
                  :key="o.value"
                  :value="o.value"
                  :data-checked="o.value === value"
                  :disabled="o.disabled"
                  @select.prevent="choose(o.value)"
                >
                  <span class="flex flex-col items-start"
                    ><span>{{ o.label }}</span
                    ><span v-if="o.description" class="text-xs text-muted-foreground">{{
                      o.description
                    }}</span></span
                  >
                </CommandItem>
                <div
                  v-if="g.loading"
                  class="flex items-center gap-1.5 px-2 py-1 text-xs text-muted-foreground"
                >
                  <LoaderCircle aria-hidden="true" class="size-4 animate-spin" />{{ loadingLabel }}
                </div>
              </CommandGroup>
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>
      <Select
        v-else
        :open="open"
        :model-value="value ?? ''"
        :disabled="disabled"
        @update:open="show"
        @update:model-value="onValue(String($event))"
      >
        <SelectTrigger
          :size="size === 'sm' ? 'sm' : 'default'"
          :class="
            emphasis === 'quiet' &&
            'border-transparent bg-transparent shadow-none dark:bg-transparent'
          "
          :aria-label="label"
          data-aparte-part="trigger"
          ><SelectValue :placeholder="placeholder">{{
            current ?? placeholder
          }}</SelectValue></SelectTrigger
        >
        <SelectContent :aria-label="label" @keydown.esc="leave">
          <SelectGroup v-for="g in groups" :key="g.id">
            <SelectLabel v-if="g.label">{{ g.label }}</SelectLabel>
            <SelectItem
              v-for="o in g.options"
              :key="o.value"
              :value="o.value"
              :disabled="o.disabled"
            >
              <span class="flex flex-col items-start"
                ><span>{{ o.label }}</span
                ><span v-if="o.description" class="text-xs text-muted-foreground">{{
                  o.description
                }}</span></span
              >
            </SelectItem>
            <div
              v-if="g.loading"
              class="flex items-center gap-1.5 px-2 py-1 text-xs text-muted-foreground"
            >
              <LoaderCircle aria-hidden="true" class="size-4 animate-spin" />{{ loadingLabel }}
            </div>
          </SelectGroup>
        </SelectContent>
      </Select>
    </div>
  </Level>
</template>
