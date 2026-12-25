<script setup lang="ts">
import { nextTick, provide, ref, watchEffect } from 'vue'
import { mountButton } from '@aparte/core'
import type { AparteKit } from '@aparte/core/kit'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import type { RealChat } from '../../../../e2e/kit/realchat'
import Chat from './Chat.vue'
import Heavy from './Heavy.vue'
import { WORKSPACE } from './workspace'

const { kit, dialog } = defineProps<{ kit: AparteKit | null; dialog: boolean }>()
provide(WORKSPACE, 'acme')
const page = ref(0)
const open = ref(true)
watchEffect(() => { document.documentElement.dataset['appDialog'] = dialog ? String(open.value) : 'none' })

function ready(real: RealChat) {
  real.navigate = async (every) => {
    const box = real.chat.appendChild(document.createElement('div'))
    let n = 0
    const ask = () => ({ label: `Count ${n}`, onAct() {} })
    const handle = mountButton(box, ask(), { owner: box })
    await new Promise((done) => setTimeout(done, 100))
    const start = performance.now()
    const timer = every ? setInterval(() => { n++; handle.update(ask()) }, every) : 0
    page.value++
    await nextTick()
    clearInterval(timer)
    const took = performance.now() - start
    handle.destroy()
    box.remove()
    return took
  }
}
</script>

<template>
  <div id="page" :data-page="page"><template v-if="page"><Heavy v-for="n in 100" :key="`${page}-${n}`" /></template></div>
  <Dialog v-if="dialog" v-model:open="open">
    <DialogContent class="sm:max-w-3xl" :aria-describedby="undefined" style="height: 620px; overflow: hidden">
      <DialogTitle>The app's window</DialogTitle>
      <Chat :kit="kit" height="540px" @ready="ready" />
    </DialogContent>
  </Dialog>
  <Chat v-else :kit="kit" height="100dvh" @ready="ready" />
</template>
