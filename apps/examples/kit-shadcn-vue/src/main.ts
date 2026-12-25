/**
 * An app with a chat drawn by its own shadcn-vue components. `?dialog` puts the chat in a `Dialog`
 * of the app, `?kit=native|aparte` takes the kit away or puts aparté's own, `?dark` is the dark theme.
 */
import { createApp } from 'vue';
import { aparteGlobalConfig } from '@aparte/core';
// The chat's own sheet: an app with a kit of its own does not load aparté's look.
import '@aparte/core/styles.css';
import { defineKit } from '@aparte/vue/kit';
import { aparteKit } from '@/components/aparte-kit';
import App from './App.vue';
import WorkspaceButton from './WorkspaceButton.vue';
import './assets/index.css';
import './app.css';

const query = new URLSearchParams(location.search);
document.documentElement.classList.toggle('dark', query.has('dark'));
if (query.get('kit') === 'aparte') {
    await import('@aparte/kit/styles.css');
    (await import('@aparte/kit')).setupAparteKit();
}

const own = aparteGlobalConfig.getKit() ?? null;
const mine = defineKit({ contract: 1, name: aparteKit.name, roles: { button: WorkspaceButton } });
const kit = query.has('kit') ? (query.get('kit') === 'aparte' ? own : null) : { ...aparteKit, roles: { ...aparteKit.roles, ...mine.roles } };
createApp(App, { kit, dialog: query.has('dialog') }).mount('#app');
