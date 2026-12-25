import { createApp } from 'vue';
import { aparteGlobalConfig } from '@aparte/core';
import '@aparte/core/styles.css';
import { vuetify } from './vuetify';
import './app.css';
import App from './App.vue';
import { materialIcons } from './kit/look';

aparteGlobalConfig.setIconProvider(materialIcons);
createApp(App).use(vuetify).mount('#app');
