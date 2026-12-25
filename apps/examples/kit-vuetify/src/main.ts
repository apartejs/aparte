import { createApp } from 'vue';
import { aparteGlobalConfig } from '@aparte/core';
import '@aparte/core/styles.css';
import { followDark } from '../../../../e2e/kit/dark';
import { vuetify } from './vuetify';
import './app.css';
import App from './App.vue';
import { materialIcons } from './kit/look';

aparteGlobalConfig.setIconProvider(materialIcons);
followDark((dark) => vuetify.theme.change(dark ? 'dark' : 'light'));
createApp(App).use(vuetify).mount('#app');
