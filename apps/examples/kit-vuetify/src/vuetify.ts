/** The app's own Vuetify, as `npm create vuetify` sets it up: its icons are a font, and Material 3 in light and in dark. */
import '@fontsource/roboto/400.css';
import '@fontsource/roboto/500.css';
import '@fontsource/roboto/700.css';
import '@mdi/font/css/materialdesignicons.css';
import 'vuetify/styles';
import { createVuetify } from 'vuetify';

export const vuetify = createVuetify({
    theme: { defaultTheme: new URLSearchParams(location.search).has('dark') ? 'dark' : 'light' },
});
