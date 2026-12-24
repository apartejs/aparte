import { fileURLToPath } from 'node:url';
import { defineConfig, mergeConfig, type UserConfig } from 'vite';
import app from './vite.config';

/** The site's home page scene (`home.html`), alone, in a folder of its own. */
export default defineConfig(async (env) => {
    const base: UserConfig = await app(env);
    const page = fileURLToPath(new URL('./home.html', import.meta.url));
    return mergeConfig({ ...base, build: {} }, { build: { outDir: 'dist/home', emptyOutDir: true, rollupOptions: { input: page } } });
});
