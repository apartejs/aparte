<script setup lang="ts">
// What every role stands in. What floats goes in aparté's layer, in the direction of the chat.
import { ConfigProvider, injectConfigProviderContext } from 'reka-ui'
import { useRoleSlot } from '@aparte/vue/kit'
import { TooltipProvider } from '@/components/ui/tooltip'

const slot = useRoleSlot()
// A provider inside another starts from Reka's own settings: yours are handed on.
const app = injectConfigProviderContext(null as never) as ReturnType<
  typeof injectConfigProviderContext
> | null
</script>

<template>
  <ConfigProvider
    :teleport-to="slot.layer"
    :dir="slot.dir"
    :locale="app?.locale?.value"
    :nonce="app?.nonce?.value"
    :scroll-body="app?.scrollBody?.value ?? true"
    :use-id="app?.useId"
  >
    <TooltipProvider :delay-duration="300" disable-hoverable-content ignore-non-keyboard-focus
      ><slot
    /></TooltipProvider>
  </ConfigProvider>
</template>
