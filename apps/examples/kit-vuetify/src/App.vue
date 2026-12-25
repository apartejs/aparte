<script setup lang="ts">
/**
 * An app with a chat drawn by its own Vuetify components. `?dialog` puts the chat in a `VDialog` of
 * the app, `?kit=native` takes the kit away, `?dark` is the dark theme.
 */
import { defineComponent, h, inject, provide, ref, watchEffect } from 'vue';
import { defineKit } from '@aparte/vue/kit';
import { VApp } from 'vuetify/components/VApp';
import { VCard, VCardText, VCardTitle } from 'vuetify/components/VCard';
import { VDialog } from 'vuetify/components/VDialog';
import { VLocaleProvider } from 'vuetify/components/VLocaleProvider';
import { draws } from '../../../../e2e/kit/realchat';
import Chat from './Chat.vue';
import { chatRoles, vuetifyKit } from './kit/aparte-kit';

const query = new URLSearchParams(location.search);
/** A context of the app, above the chat: the buttons of the kit read it, which no kit could without the wrapper. */
provide('workspace', 'acme');
const Button = defineComponent({
    inheritAttrs: false,
    setup(_, { attrs }) {
        const workspace = inject('workspace', 'nowhere');
        return () => { draws.count++; return h('span', { style: 'display: contents', 'data-workspace': workspace }, h(chatRoles.button, attrs as never)); };
    },
});
const kit = query.get('kit') === 'native' ? null
    : { ...vuetifyKit, roles: { ...vuetifyKit.roles, ...defineKit({ contract: 1, name: vuetifyKit.name, roles: { button: Button } }).roles } };

/** Vuetify keeps its own reading direction: here it is the page's, as an app that changes its language says it. */
const page = document.documentElement, rtl = ref(page.dir === 'rtl');
new MutationObserver(() => { rtl.value = page.dir === 'rtl'; }).observe(page, { attributeFilter: ['dir'] });
const open = ref(true);
watchEffect(() => { document.documentElement.dataset['appDialog'] = query.has('dialog') ? String(open.value) : 'none'; });
</script>

<template>
  <VLocaleProvider :rtl="rtl" style="display: contents"><VApp>
    <VDialog v-if="query.has('dialog')" v-model="open" max-width="800">
      <VCard height="620">
        <VCardTitle>The app's window</VCardTitle>
        <VCardText class="pa-0"><Chat :kit="kit" height="540px" /></VCardText>
      </VCard>
    </VDialog>
    <Chat v-else :kit="kit" height="100dvh" />
  </VApp></VLocaleProvider>
</template>
