import { defineConfig } from 'vite';
import { svelte } from '@sveltejs/vite-plugin-svelte';

// It consumes the wrapper's SOURCE through the `svelte` export condition, so this app's own
// compiler produces the output: a precompiled bundle holds one major, and it once imported a
// module (`svelte/internal`) the next one had dropped, which no test inside the package could see.
export default defineConfig({
    base: './',
    plugins: [svelte()],
    resolve: { dedupe: ['svelte'] },
});
