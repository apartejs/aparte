<script setup lang="ts">
// Your Tooltip around a button, or the button alone when there is nothing to say.
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'

defineProps<{ label: string | null }>()
</script>

<template>
  <Tooltip v-if="label">
    <TooltipTrigger as-child><slot /></TooltipTrigger>
    <TooltipContent>{{ label }}</TooltipContent>
  </Tooltip>
  <slot v-else />
</template>
