/**
 * The chat of the site's `/compose/` page, drawn with Vuetify: the page and its script are the site's
 * (`apps/docs/src/home/scene.ts`), the kit is this app's. Built by `apps/docs/scripts/build-home-kits.mjs`.
 * The scene writes the chat as a tag: this app lends it Vuetify, as the chat of the wrapper would.
 */
import { createApp, defineComponent, getCurrentInstance } from 'vue';
import { aparteGlobalConfig } from '@aparte/core';
import '@aparte/core/styles.css';
import { begin } from '../../../docs/src/home/scene';
import '../../../docs/src/home/scene.css';
import { leaveOutlet } from '../../../../packages/wrappers/vue/src/internal/outlet';
import { vuetifyKit } from './kit/aparte-kit';
import { materialIcons } from './kit/look';
import '@fontsource/roboto/400.css';
import '@fontsource/roboto/500.css';
import 'vuetify/styles';
import { createVuetify } from 'vuetify';
import { aliases, mdi } from 'vuetify/iconsets/mdi-svg';

// The other way Vuetify draws its icons, for a page of the site to load no font of seven thousand.
const vuetify = createVuetify({ icons: { defaultSet: 'mdi', aliases, sets: { mdi } } });

const page = document.documentElement;
const follow = (): void => {
    const theme = page.dataset['aparteTheme'] === 'dark' ? 'dark' : 'light';
    vuetify.theme.change(theme);
    document.body.className = `v-theme-provider v-theme--${theme}`;
};
const Lend = defineComponent({ setup() { leaveOutlet(document.body, getCurrentInstance()); return () => null; } });
createApp(Lend).use(vuetify).mount(document.body.appendChild(document.createElement('div')));
new MutationObserver(follow).observe(page, { attributeFilter: ['data-aparte-theme'] });
follow();

aparteGlobalConfig.setIconProvider(materialIcons);
void begin(vuetifyKit);
