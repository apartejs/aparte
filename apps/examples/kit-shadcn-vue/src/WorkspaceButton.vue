<script setup lang="ts">
import { inject, onUpdated } from 'vue'
import type { KitProps } from '@aparte/vue/kit'
import { chatRoles } from '@/components/aparte-kit'
import { draws } from '../../../../e2e/kit/realchat'
import { WORKSPACE } from './workspace'

const props = defineProps<KitProps['button']>()
const workspace = inject(WORKSPACE, 'nowhere')
draws.count++
onUpdated(() => { draws.count++ })
</script>

<template>
  <span class="contents" :data-workspace="workspace"><component :is="chatRoles.button" v-bind="props" /></span>
</template>
