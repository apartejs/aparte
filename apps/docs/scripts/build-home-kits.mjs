/**
 * The home page's two other chats, and those of `/compose/`: the conversation of `src/home/scene.ts`, drawn by the apps of
 * `apps/examples/` with their own components. Each is built as a small static app and copied where the page opens it,
 * `public/preview/home/<kit>/`, which git ignores.
 *
 *     node scripts/build-home-kits.mjs            all of them
 *     node scripts/build-home-kits.mjs shadcn     one
 */
import { spawn } from 'node:child_process';
import { cpSync, existsSync, renameSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const examples = fileURLToPath(new URL('../../examples/', import.meta.url));
const out = fileURLToPath(new URL('../public/preview/home/', import.meta.url));
const vite = (app) => ({ app, page: 'home.html', build: ['vite', 'build', '--config', 'vite.home.config.ts'] });
const KITS = {
    shadcn: vite('kit-shadcn'),
    material: { app: 'kit-material', page: 'index.html', build: ['ng', 'build', '--configuration', 'home'] },
    bootstrap: vite('kit-bootstrap'),
    daisyui: vite('kit-daisyui'),
    mui: vite('kit-mui'),
    vuetify: vite('kit-vuetify'),
    antd: vite('kit-antd'),
    mantine: vite('kit-mantine'),
    tailwind: vite('kit-tailwind'),
};

const asked = process.argv.slice(2);
const waiting = Object.entries(KITS).filter(([kit]) => asked.length === 0 || asked.includes(kit));

/** What a build says is shown whole once it ends: several run at once. */
const run = (command, cwd) => new Promise((done) => {
    const child = spawn(command, { cwd, shell: true, windowsHide: true });
    let said = '';
    for (const stream of [child.stdout, child.stderr]) stream.on('data', (data) => { said += data; });
    child.on('close', (code) => done({ code, said }));
});
async function build([kit, { app, page, build: words }]) {
    const { code, said } = await run(`pnpm exec ${words.join(' ')}`, `${examples}${app}`);
    if (code !== 0) throw new Error(`[home-kits] ${app} did not build:\n${said}`);
    if (!existsSync(`${examples}${app}/dist/home/${page}`)) throw new Error(`[home-kits] ${app} built no dist/home/${page}.`);
    rmSync(`${out}${kit}`, { recursive: true, force: true });
    cpSync(`${examples}${app}/dist/home`, `${out}${kit}`, { recursive: true });
    if (page !== 'index.html') renameSync(`${out}${kit}/${page}`, `${out}${kit}/index.html`);
    console.log(`[home-kits] ${kit}: ${app} → public/preview/home/${kit}/`);
}
// Four at a time: a runner's cores.
await Promise.all(Array.from({ length: 4 }, async () => { for (let next = waiting.shift(); next; next = waiting.shift()) await build(next); }));
