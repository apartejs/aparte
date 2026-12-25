<script setup lang="ts">
import type { KitProps } from '@aparte/vue/kit'

/** A component that throws: in its template, or in what its click calls. */
const { when, props } = defineProps<{ when: 'mount' | 'update' | 'click'; props: KitProps['button'] }>()
const said = () => {
  if (when === 'mount' || (when === 'update' && props.label.endsWith('two'))) throw new Error(`faulty at its ${when}`)
  return props.label
}
const click = () => {
  if (when === 'click') throw new Error('faulty at a click')
  props.onAct()
}
</script>

<template><button type="button" data-aparte-part="root" @click="click">{{ said() }}</button></template>
