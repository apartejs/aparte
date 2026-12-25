/** The app's own Vuetify, as `npm create vuetify` sets it up: Material 3 in light and in dark. */
import '@fontsource/roboto/400.css';
import '@fontsource/roboto/500.css';
import '@fontsource/roboto/700.css';
import 'vuetify/styles';
import { createVuetify } from 'vuetify';
import { aliases, mdi } from 'vuetify/iconsets/mdi-svg';

export const vuetify = createVuetify({
    icons: { defaultSet: 'mdi', aliases, sets: { mdi } },
    theme: { defaultTheme: new URLSearchParams(location.search).has('dark') ? 'dark' : 'light' },
});
