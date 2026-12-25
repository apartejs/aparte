<script setup lang="ts">
// Put INSIDE what moves: it leaves the page once Reka's exit animation is over, and tells aparté.
import { onUnmounted } from 'vue'

const p = defineProps<{ open: boolean; onClosed(): void }>()
onUnmounted(() => {
  if (!p.open) p.onClosed()
})
</script>

<template><span hidden /></template>
