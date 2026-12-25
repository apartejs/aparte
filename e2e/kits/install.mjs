/**
 * Installs a kit as a reader does, in a new app outside the repository, and plays the kit suite on what comes out.
 *
 *     node e2e/kits/install.mjs --kit <shadcn|shadcn-radix|shadcn-vue|shadcn-svelte|material|next|all>
 *         [--from local|npm]    this checkout's packages and registry, served on this machine (the default), or the published ones
 *         [--latest]            the newest command lines, and what they install, instead of the ones named below
 *         [--engine chromium]   chromium, firefox or webkit
 *         [--registry <dir>]    another folder than the one the site serves: a registry broken on purpose
 *         [--work <dir>]        where the apps go: a new temporary folder by default
 *         [--only-install]      stops once the app is built
 *         [--only-play]         plays the suite on the apps of `--work`, installed before
 *
 * The app is made by its library's own command and the kit installed by the one its page gives. A `button` changed by hand
 * before is the same after, and the chat wears it. Then the types, a production build, and the `kit-*` specs on that build.
 */
import { spawn } from 'node:child_process';
import { cpSync, createReadStream, existsSync, mkdirSync, mkdtempSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs, stripVTControlCharacters } from 'node:util';
import { buildAll } from '../../scripts/gen-kit-registry.mjs';
import { inPreMode } from '../../scripts/publishable.mjs';
import { serve } from './local-registry.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const { values: options } = parseArgs({ options: {
    kit: { type: 'string', default: 'all' }, from: { type: 'string', default: 'local' }, latest: { type: 'boolean', default: false },
    engine: { type: 'string', default: 'chromium' }, registry: { type: 'string' }, work: { type: 'string' }, 'only-install': { type: 'boolean', default: false }, 'only-play': { type: 'boolean', default: false },
} });
const local = options.from === 'local';

/** Each command line, as the kits were last played with it. `kits-latest.yml` plays the newest every week. */
const PINNED = { shadcn: '4.24.1', 'shadcn-vue': '2.9.0', 'shadcn-svelte': '1.8.2', sv: '1.12.1', '@angular/cli': '22.3.2', node: '24.15.0' };
/** Node's own `latest` is a version nobody runs yet: the newest of the line Angular is played on. */
const cli = (name) => `${name}@${!options.latest ? PINNED[name] : name === 'node' ? PINNED.node.split('.')[0] : 'latest'}`;
const npmHome = [join(dirname(process.execPath), 'node_modules/npm/bin'), join(dirname(process.execPath), '../lib/node_modules/npm/bin')].find(existsSync);
if (!npmHome) throw new Error(`no npm beside ${process.execPath}`);

const work = options.work ? resolve(options.work) : mkdtempSync(join(tmpdir(), 'aparte-kits-'));
/** `next` until 2.0 is out, as in the registry's own items. Of the local server the two are one. */
const ours = (...names) => names.map((name) => `@aparte/${name}@${!local && inPreMode(root) ? 'next' : 'latest'}`);
/** What the pages of the suite need besides the kit. */
const PAGES = ['core', 'kit', 'plugin-model-selector', 'plugin-streaming-markdown', 'provider-scenario'];
let site = { url: inPreMode(root) ? 'https://apartejs.dev/next' : 'https://apartejs.dev', close() {} };

// ─── Commands ────────────────────────────────────────────────────────────────

/**
 * A program of node, without a window of its own. `answers` is typed at once, and nothing after: a command line that asks
 * goes on listening, and never ends, while its keyboard is there. `asked` is for one that draws its questions and reads a key
 * only then: each is `[what the question says, the key]`.
 */
function node(cwd, args, { answers = null, asked = null, env = {}, shown = false } = {}) {
    return new Promise((done, fail) => {
        const child = spawn(process.execPath, args, { cwd, windowsHide: true, stdio: shown ? 'inherit' : [answers || asked ? 'pipe' : 'ignore', 'pipe', 'pipe'], env: { ...process.env, ...env } });
        let said = '';
        const hear = (chunk) => {
            said += chunk;
            const drawn = stripVTControlCharacters(String(chunk));
            const key = asked && /Yes.*\/.*No/.test(drawn) && asked.find(([question]) => question.test(drawn))?.[1];
            if (key) child.stdin.write(key);
        };
        child.stdout?.on('data', hear);
        child.stderr?.on('data', hear);
        if (answers) child.stdin.end(answers);
        child.on('close', (status) => { if (status === 0) done(said); else fail(new Error(`${args.slice(1).join(' ')} → ${status}\n${said.slice(-5000)}`)); });
    });
}
async function run(cwd, tool, args, typing = {}) {
    const since = Date.now();
    const said = await node(cwd, [join(npmHome, `${tool}-cli.js`), ...args], { ...typing, env: {
        CI: '1', NG_CLI_ANALYTICS: 'false', npm_config_userconfig: join(work, '.npmrc'), npm_config_yes: 'true', npm_config_fund: 'false', npm_config_audit: 'false', npm_config_update_notifier: 'false',
        // What was downloaded once is taken again, unless the newest is what is asked for.
        npm_config_prefer_offline: String(!options.latest),
    } });
    console.log(`[install] ${tool} ${args.join(' ').slice(0, 140)}  (${Math.round((Date.now() - since) / 1000)} s)`);
    return said;
}
const npx = (cwd, args, more) => run(cwd, 'npx', args, more);
const add = (app, ...names) => run(app, 'npm', ['install', ...names]);

// ─── The app's files ─────────────────────────────────────────────────────────

const edit = (file, change) => writeFileSync(file, change(readFileSync(file, 'utf8')));
/** The pages of the example, in an app that is not in the repository: `e2e/kit/` comes with them, at `at`. */
function pages(example, from, to, at, files, change = (text) => text) {
    for (const file of ['harness.ts', 'realchat.ts', 'check.ts']) cpSync(join(root, 'e2e/kit', file), join(to, 'kit', file));
    for (const [name, target = name] of files.map((one) => [one].flat())) {
        mkdirSync(dirname(join(to, target)), { recursive: true });
        writeFileSync(join(to, target), change(readFileSync(join(root, 'apps/examples', example, from, name), 'utf8').replace(/(?:\.\.\/)+e2e\/kit\//g, at), name));
    }
}
/** One build for the two pages: `/` is the chat, `/conformance/` the page of the suite. */
const entry = "if (location.pathname.startsWith('/conformance')) void import('./conformance')\nelse void import('./page')\n\nexport {}\n";

/** A button the reader has changed: the installation leaves it alone, and it is the one the chat wears. */
const MARK = 'decoration-dashed';
async function aroundMyButton(file, install) {
    edit(file, (text) => {
        if (!text.includes('inline-flex shrink-0')) throw new Error(`${file} is not written as it was: mark another of its classes`);
        return text.replace('inline-flex shrink-0', `${MARK} inline-flex shrink-0`);
    });
    const mine = readFileSync(file, 'utf8');
    await install();
    if (readFileSync(file, 'utf8') !== mine) throw new Error(`${file} was written over: a reader loses what they changed`);
}

// ─── The kits ────────────────────────────────────────────────────────────────

const shadcn = (base, example) => ({
    project: example, folder: 'dist',
    async make(home, app) {
        await npx(home, [cli('shadcn'), 'init', '-t', 'vite', '-b', base, '-p', 'nova', '-n', 'app', '-y']);
        await npx(app, [cli('shadcn'), 'add', 'button', '-y']);
        await aroundMyButton(join(app, 'src/components/ui/button.tsx'), async () => {
            await npx(app, [cli('shadcn'), 'registry', 'add', `@aparte=${site.url}/r/styles/{style}/{name}.json`], { answers: 'y\n' });
            await npx(app, [cli('shadcn'), 'add', '@aparte/chat-kit'], { answers: 'n\n'.repeat(20) });
        });
        await add(app, ...ours(...PAGES));
        pages(example, 'src', join(app, 'src'), './kit/', ['chat.tsx', 'app.css', ['main.tsx', 'page.tsx'], 'conformance.tsx', ...(example === 'kit-shadcn' ? ['start/my-kit.tsx'] : [])], (text) => text
            // The example lends the page a place from inside the wrapper: here the kit is drawn in a tree of its own.
            .replace(/^import \{ useOutlet \}.*\n|^function Lend.*\n|^flushSync\(.*\n/gm, '').replace(/^import \{ StrictMode, useRef, type ReactNode \}.*\n/m, '')
            .replace("getElementById('app')", "getElementById('root')").replace(/^import \{ flushSync \}.*\n/m, '').replace(/^import \{ createRoot \}.*\n(?=import \{ flushSync|import '@aparte\/core'\n)/m, ''));
        writeFileSync(join(app, 'src/main.tsx'), entry);
    },
    build: (app) => run(app, 'npm', ['run', 'build']),
});

/** What shadcn-svelte asks: to go on, and whether to write over the button that is there. */
const SVELTE = [[/overwrite (all existing|your existing)/, 'n'], [/Ready to install|Continue\?/, 'y']];

const KITS = {
    shadcn: shadcn('base', 'kit-shadcn'),
    'shadcn-radix': shadcn('radix', 'kit-shadcn-radix'),
    'shadcn-vue': {
        project: 'kit-shadcn-vue', folder: 'dist',
        async make(home, app) {
            await npx(home, [cli('shadcn-vue'), 'init', '-t', 'vite', '-d', '-n', 'app']);
            await npx(app, [cli('shadcn-vue'), 'add', 'button', '-y']);
            await aroundMyButton(join(app, 'src/components/ui/button/index.ts'), () => npx(app, [cli('shadcn-vue'), 'add', `${site.url}/r/vue/chat-kit.json`], { answers: 'n\n'.repeat(20) }));
            await add(app, ...ours(...PAGES));
            pages('kit-shadcn-vue', 'src', join(app, 'src'), './kit/', ['App.vue', 'Chat.vue', 'Heavy.vue', 'WorkspaceButton.vue', 'Faulty.vue', 'workspace.ts', 'app.css', ['main.ts', 'page.ts'], 'conformance.ts', ...['my-kit.ts', 'MyButton.vue', 'MyField.vue', 'MyDialog.vue'].map((name) => `start/${name}`)]);
            writeFileSync(join(app, 'src/main.ts'), entry);
        },
        build: (app) => run(app, 'npm', ['run', 'build']),
    },
    'shadcn-svelte': {
        project: 'kit-shadcn-svelte', folder: 'dist',
        async make(home, app) {
            await npx(home, [cli('sv'), 'create', 'app', '--template', 'minimal', '--types', 'ts', '--no-add-ons', '--no-install']);
            await npx(app, [cli('sv'), 'add', 'tailwindcss=plugins:none', '--no-git-check', '--install', 'npm']);
            const lib = ['components', 'utils', 'hooks'].flatMap((name) => [`--${name}-alias`, `#lib/${name}`]);
            await npx(app, [cli('shadcn-svelte'), 'init', '--preset', 'nova', '--css', 'src/routes/layout.css', '--base-color', 'neutral', '--lib-alias', '#lib', '--ui-alias', '#lib/components/ui', ...lib], { asked: SVELTE });
            await npx(app, [cli('shadcn-svelte'), 'add', 'button', '-y']);
            await aroundMyButton(join(app, 'src/lib/components/ui/button/button.svelte'), () => npx(app, [cli('shadcn-svelte'), 'add', `${site.url}/r/svelte/chat-kit.json`], { asked: SVELTE }));
            await add(app, ...ours(...PAGES), '@sveltejs/adapter-static');
            pages('kit-shadcn-svelte', 'src/lib', join(app, 'src/lib'), './kit/', ['Chat', 'Heavy', 'WorkspaceButton', 'Faulty', 'FaultyMount', 'FaultyUpdate', 'FaultyClick', 'start/MyButton', 'start/MyField', 'start/MyDialog'].map((name) => `${name}.svelte`).concat('start/my-kit.ts'));
            // Its alias wants the name of the file whole.
            pages('kit-shadcn-svelte', 'src/routes', join(app, 'src/routes'), '#lib/kit/', ['+page.svelte', '+layout.svelte', '+layout.ts', 'app.css', 'conformance/+page.svelte'], (text) => text.replace(/#lib\/kit\/\w+/g, '$&.js'));
            edit(join(app, 'src/app.html'), (text) => text.replace('%sveltekit.head%', '<title>A chat</title>\n\t\t%sveltekit.head%')); // the template names no page
            edit(join(app, 'vite.config.ts'), (text) => text.replace('adapter-auto', 'adapter-static').replace('adapter: adapter()', "adapter: adapter({ pages: 'dist', assets: 'dist', fallback: 'index.html' })"));
        },
        async build(app) { await run(app, 'npm', ['run', 'check']); await run(app, 'npm', ['run', 'build']); },
    },
    material: {
        project: 'kit-material', folder: 'dist/app/browser',
        // Angular's command line names the versions of Node it takes: it gets one of its own.
        ng: (cwd, ...args) => npx(cwd, ['-p', cli('node'), '-p', cli('@angular/cli'), 'ng', ...args]),
        async make(home, app) {
            await this.ng(home, 'new', 'app', '--style=scss', '--ssr=false', '--skip-git', '--package-manager=npm', '--defaults', '--interactive=false');
            await this.ng(app, 'add', '@angular/material', '--skip-confirmation', '--defaults', '--interactive=false');
            await add(app, ...ours('angular', 'kit-material', ...PAGES));
            pages('kit-material', 'src', join(app, 'src'), './kit/', ['app.ts', 'conformance.ts', 'main.ts', 'start/my-kit.ts']);
            edit(join(app, 'src/index.html'), (text) => text.replace('<app-root></app-root>', ''));
            const sheet = readFileSync(join(root, 'apps/examples/kit-material/src/styles.scss'), 'utf8');
            edit(join(app, 'src/styles.scss'), (text) => `${text}\nhtml.dark body { color-scheme: dark; }\n${sheet.slice(sheet.indexOf('.chat-page'))}`);
            edit(join(app, 'angular.json'), (text) => {
                const json = JSON.parse(text), { build } = json.projects.app.architect;
                build.options.styles = ['src/styles.scss', '@aparte/core/styles.css', '@aparte/kit-material/styles.css']; // as its page says
                delete build.configurations.production.budgets;
                return JSON.stringify(json, null, 2);
            });
        },
        build(app) { return this.ng(app, 'build'); },
    },
    /** The kit of `shadcn`, imported by a page of the server. No suite here: what a server renders wakes up, and wears the kit. */
    next: {
        async make(home, app) {
            await npx(home, [cli('shadcn'), 'init', '-t', 'next', '-b', 'base', '-p', 'nova', '-n', 'app', '-y']);
            await npx(app, [cli('shadcn'), 'registry', 'add', `@aparte=${site.url}/r/styles/{style}/{name}.json`], { answers: 'y\n' });
            await npx(app, [cli('shadcn'), 'add', '@aparte/chat-kit'], { answers: 'n\n'.repeat(20) });
            await add(app, ...ours('provider-scenario'));
            writeFileSync(join(app, 'app/page.tsx'), "import { chatRoles } from '@/components/aparte-kit'\nimport { Chat } from './chat'\n\nexport default function Page() {\n  return <main data-kit={typeof chatRoles} style={{ height: '100dvh' }}><Chat /></main>\n}\n");
            writeFileSync(join(app, 'app/chat.tsx'), "'use client'\nimport { aparteGlobalConfig } from '@aparte/core'\nimport '@aparte/core/styles.css'\nimport { createScenarioProvider } from '@aparte/provider-scenario'\nimport { AparteChat, useAparteClient } from '@aparte/react'\nimport { aparteKit } from '@/components/aparte-kit'\n\naparteGlobalConfig.setKit(aparteKit)\naparteGlobalConfig.registerAIProvider(createScenarioProvider({ turns: ['Hello.'] }))\n\nexport function Chat() {\n  useAparteClient()\n  return <AparteChat style={{ height: '100%' }} />\n}\n");
        },
        build: (app) => run(app, 'npm', ['run', 'build']),
        async play(app) {
            const port = 5333 + Number(process.env.E2E_PORT_SHIFT ?? 0), page = spawn(process.execPath, [join(app, 'node_modules/next/dist/bin/next'), 'start', '-p', String(port)], { cwd: app, windowsHide: true, stdio: 'ignore' });
            // It listens a little after it is started.
            for (let tries = 0; tries < 60 && !await fetch(`http://localhost:${port}`).then(() => true, () => false); tries++) await new Promise((done) => { setTimeout(done, 500); });
            try { await suite('kit-next', `http://localhost:${port}`, 'kit-installed.spec.ts'); } finally { page.kill(); }
        },
    },
};

// ─── The suite ───────────────────────────────────────────────────────────────

const TYPES = { '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' };
/** A build, as a host serves it: an address without a file is the app's page. */
async function host(folder) {
    const server = createServer((request, response) => {
        const asked = join(folder, decodeURIComponent(new URL(request.url, 'http://x').pathname));
        const file = existsSync(asked) && statSync(asked).isFile() ? asked : join(folder, 'index.html');
        response.writeHead(200, { 'content-type': `${TYPES[extname(file)] ?? 'application/octet-stream'}; charset=utf-8` });
        createReadStream(file).pipe(response);
    });
    await new Promise((done) => { server.listen(0, '127.0.0.1', done); });
    return { url: `http://127.0.0.1:${server.address().port}`, close() { server.close(); server.closeAllConnections(); } };
}
const suite = (project, url, ...specs) => node(join(root, 'e2e'), [join(root, 'e2e/node_modules/@playwright/test/cli.js'), 'test', '--config', 'playwright.installed.config.ts', ...specs],
    { shown: true, env: { KIT_PROJECT: project, KIT_URL: url, KIT_ENGINE: options.engine } });

const home = (name) => join(work, name, 'app');
async function install(name) {
    if (existsSync(home(name))) throw new Error(`${home(name)} is there already: take another --work`);
    mkdirSync(dirname(home(name)), { recursive: true });
    await KITS[name].make(dirname(home(name)), home(name));
    await KITS[name].build(home(name));
    console.log(`[install] ${name}: installed, typed and built in ${home(name)}`);
}
async function play(name) {
    const kit = KITS[name];
    if (kit.play) { await kit.play(home(name)); return; }
    const page = await host(join(home(name), kit.folder));
    try { await suite(kit.project, page.url); } finally { page.close(); }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
    const names = options.kit === 'all' ? Object.keys(KITS) : options.kit.split(',');
    for (const name of names) if (!KITS[name]) throw new Error(`--kit ${name}: one of ${Object.keys(KITS).join(', ')}, or all`);
    mkdirSync(work, { recursive: true });
    if (local && !options['only-play']) {
        const registry = options.registry ? resolve(options.registry) : join(work, 'r');
        if (!options.registry) buildAll(root, registry);
        site = await serve({ root, work, registry, names: ['react', 'vue', 'svelte', 'angular', 'kit-material', ...PAGES].map((name) => `@aparte/${name}`) });
    }
    writeFileSync(join(work, '.npmrc'), site.npmrc ?? '');
    const failed = new Set();
    const told = (name) => (error) => { failed.add(name); console.error(`[install] ${name}: FAILED\n${error.message}`); };
    // Three at a time are made, then each is played alone: what is measured in a browser wants the machine.
    const waiting = options['only-play'] ? [] : [...names];
    await Promise.all([1, 2, 3].map(async () => { for (let name = waiting.shift(); name; name = waiting.shift()) await install(name).catch(told(name)); }));
    if (!options['only-install']) for (const name of names) if (!failed.has(name)) await play(name).then(() => console.log(`[install] ${name}: PASSED`), told(name));
    await site.close();
    if (failed.size) { console.error(`[install] failed: ${[...failed].join(', ')}`); process.exitCode = 1; }
}
