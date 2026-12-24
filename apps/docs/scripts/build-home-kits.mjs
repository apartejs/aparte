/**
 * The home page's two other chats: the conversation of `src/home/scene.ts`, drawn by the shadcn/ui and Angular Material
 * apps of `apps/examples/`, with their own components. Each is built as a small static app and copied where the page
 * opens it, `public/preview/home/<kit>/`, which git ignores.
 *
 *     node scripts/build-home-kits.mjs            both
 *     node scripts/build-home-kits.mjs shadcn     one
 */
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, renameSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const examples = fileURLToPath(new URL('../../examples/', import.meta.url));
const out = fileURLToPath(new URL('../public/preview/home/', import.meta.url));
const KITS = {
    shadcn: { app: 'kit-shadcn', page: 'home.html', build: ['vite', 'build', '--config', 'vite.home.config.ts'] },
    material: { app: 'kit-material', page: 'index.html', build: ['ng', 'build', '--configuration', 'home'] },
};

const asked = process.argv.slice(2);
for (const [kit, { app, page, build }] of Object.entries(KITS)) {
    if (asked.length > 0 && !asked.includes(kit)) continue;
    const run = spawnSync('pnpm', ['exec', ...build], { cwd: `${examples}${app}`, stdio: 'inherit', shell: process.platform === 'win32', windowsHide: true });
    if (run.status !== 0) process.exit(run.status ?? 1);
    if (!existsSync(`${examples}${app}/dist/home/${page}`)) throw new Error(`[home-kits] ${app} built no dist/home/${page}.`);
    rmSync(`${out}${kit}`, { recursive: true, force: true });
    cpSync(`${examples}${app}/dist/home`, `${out}${kit}`, { recursive: true });
    if (page !== 'index.html') renameSync(`${out}${kit}/${page}`, `${out}${kit}/index.html`);
    console.log(`[home-kits] ${kit}: ${app} → public/preview/home/${kit}/`);
}
