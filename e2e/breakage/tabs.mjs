/*
 * tabs.mjs — two real tabs on one conversation, each writing, and nothing may be lost.
 *
 * One browser, one IndexedDB (`@aparte/plugin-storage-idb`), headless. Run by hand after a change
 * to how conversations are saved: jsdom has no second tab. Exits 1 when a pass lost something.
 *
 *   pnpm build
 *   node e2e/breakage/tabs.mjs [passes] [--browser firefox] [--ref <version>] [--beside <version>]
 *
 * Every pass plays five cases, with `navigator.locks` and without it. `--ref` plays them on a
 * published release instead of this checkout. `--beside` adds a sixth, once: that release opens
 * what two tabs of this checkout wrote, goes on from it, and this checkout reads it all back.
 */
import { createRequire } from 'node:module';
import { execSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import * as playwright from '@playwright/test';

const root = path.resolve(import.meta.dirname, '../..');
const args = process.argv.slice(2);
const option = (name) => { const at = args.indexOf(`--${name}`); return at === -1 ? undefined : args[at + 1]; };
const passes = Number(args.find((a, i) => /^\d+$/.test(a) && !args[i - 1]?.startsWith('--')) ?? 10);
const engine = option('browser') ?? 'chromium';
const esbuild = createRequire(path.join(root, 'packages/core/package.json'))('esbuild');

/** The built packages of this checkout, or of a published release. */
function builds(version) {
    if (!version) return { core: `${root}/packages/core/dist`, engine: `${root}/packages/engine/dist`, idb: `${root}/packages/plugins/storage-idb/dist` };
    const at = mkdtempSync(path.join(tmpdir(), `aparte-${version}-`));
    if (!/^[\w.-]+$/.test(version)) throw new Error(`not a version: ${version}`);
    const npm = (command) => execSync(`npm ${command}`, { cwd: at, windowsHide: true, stdio: 'ignore' });
    npm('init -y');
    npm(`install --ignore-scripts --no-audit --no-fund ${['core', 'engine', 'plugin-storage-idb'].map((name) => `@aparte/${name}@${version}`).join(' ')}`);
    const dist = (name) => {
        const dir = `${at}/node_modules/@aparte/${name}/dist`;
        if (!existsSync(dir)) throw new Error(`@aparte/${name}@${version} has no dist (${readdirSync(at)})`);
        return dir;
    };
    return { core: dist('core'), engine: dist('engine'), idb: dist('plugin-storage-idb') };
}

/** An ordinary page: a chat, its client, its conversations on disk, and a model the case writes for. */
const PAGE = `
import { aparteGlobalConfig as config, AparteClient, AparteConversationManager, AparteConversationController } from '@aparte/core';
import { createIdbStorage } from '@aparte/plugin-storage-idb';
const query = new URLSearchParams(location.search);
if (query.has('nolocks')) Object.defineProperty(Navigator.prototype, 'locks', { get: () => undefined });
const manager = window.manager = new AparteConversationManager(createIdbStorage());
await manager.init();
config.setConversationManager(manager);
config.registerAIProvider({ id: 'p', getMetadata: () => ({ id: 'p', name: 'P' }), getModels: () => [{ id: 'm', name: 'M' }], chat: async () => '' });
config.setModelConfig({ defaultProvider: 'p', defaultModel: 'm' });
window.asked = 0;
config.setTransport({ chat: async () => new ReadableStream({ start(out) {
    window.asked++;
    window.say = (delta) => { try { out.enqueue({ type: 'text', delta }); } catch {} };
    window.end = () => { try { out.enqueue({ type: 'done' }); out.close(); } catch {} };
} }) });
new AparteClient().start();
document.body.innerHTML = '<aparte-chat id="chat" style="height: 600px"></aparte-chat>';
const host = document.getElementById('chat'), view = host.viewport;
const controller = window.controller = new AparteConversationController({
    hostId: 'chat', host,
    getMessages: () => view.getMessages(), setMessages: (m) => view.setMessages(m), appendMessage: (m) => view.appendMessage(m),
    clearMessages: (o) => view.clearAll(o), exportTree: () => view.exportTree(), importTree: (t) => view.importTree(t),
}, { manager });
controller.bind();
const words = (m) => (m.segments ?? []).map((s) => s.content ?? '').join('|') || m.content || '';
window.send = (text, files) => {
    const composer = document.querySelector('aparte-composer');
    if (files) composer.addAttachments(files);
    composer.setValue(text);
    composer.submit();
};
window.shown = () => view.getMessages().map(words);
window.disk = async (id) => {
    const c = await createIdbStorage().loadFull(id);
    return c && {
        title: c.title, archived: Boolean(c.archivedAt), path: c.messages.map(words),
        all: (c.tree?.messages.map((n) => n.message) ?? c.messages).map(words),
        files: c.messages.flatMap((m) => m.attachments ?? []).filter((f) => f.blob?.size > 0).length,
    };
};
window.pictures = async () => {
    const drawn = [...document.querySelectorAll('aparte-chat-bubble img')];
    for (const img of drawn) img.loading = 'eager';
    await Promise.all(drawn.map((img) => img.decode().catch(() => {})));
    return drawn.filter((img) => img.naturalWidth > 0).length;
};
window.picture = () => new Promise((done) => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 4;
    canvas.getContext('2d').fillRect(0, 0, 4, 4);
    canvas.toBlob((blob) => done(new File([blob], 'cat.png', { type: 'image/png' })));
});
window.retry = () => view.dispatchEvent(new CustomEvent('aparte-retry', { bubbles: true, composed: true, detail: { targetId: 'chat', messageId: view.getMessages().at(-1).id } }));
if (query.get('open')) await controller.setConversationId(query.get('open'));
window.ready = true;`;

async function bundle(version) {
    const dist = builds(version);
    const out = await esbuild.build({
        stdin: { contents: PAGE, resolveDir: root, loader: 'js' },
        bundle: true, format: 'esm', target: 'es2022', write: false, logLevel: 'error', loader: { '.css': 'empty' },
        define: { 'process.env.NODE_ENV': '"production"' },
        alias: { '@aparte/core': `${dist.core}/index.js`, '@aparte/engine': `${dist.engine}/index.js`, '@aparte/plugin-storage-idb': `${dist.idb}/index.js` },
    });
    return { js: out.outputFiles[0].text, css: readFileSync(`${dist.core}/index.css`, 'utf8') };
}

const built = { now: await bundle(option('ref')) };
if (option('beside')) built.older = await bundle(option('beside'));
const browser = await playwright[engine].launch({ headless: true });
const pageErrors = new Set();

/** One person's browser: its own disk, and as many tabs as a case opens. */
async function world() {
    const context = await browser.newContext({ viewport: { width: 900, height: 800 } });
    await context.route('https://tabs.test/**', (route) => {
        const url = new URL(route.request().url());
        const build = built[url.searchParams.get('build') ?? 'now'];
        return url.pathname === '/page.js'
            ? route.fulfill({ contentType: 'text/javascript', body: build.js })
            : route.fulfill({ contentType: 'text/html', body: `<!doctype html><meta charset=utf-8><style>${build.css}</style><body><script type=module src="/page.js${url.search}"></script>` });
    });
    const open = async (id = '', extra = '') => {
        const tab = await context.newPage();
        tab.on('pageerror', (error) => pageErrors.add(error.message.slice(0, 160)));
        await tab.goto(`https://tabs.test/?open=${id}${extra}`);
        await tab.waitForFunction('window.ready');
        return tab;
    };
    return { context, open };
}

const saved = (tab) => tab.waitForTimeout(250);
const js = JSON.stringify;
/** A question and its reply, in one tab. */
async function exchange(tab, question, reply) {
    const before = await tab.evaluate('asked');
    await tab.evaluate(`send(${js(question)})`);
    await tab.waitForFunction(`asked === ${before + 1}`);
    await tab.evaluate(`say(${js(reply)}); end()`);
    await saved(tab);
}
/** A conversation with one exchange in it, open in two tabs. */
async function twoTabs(w, extra) {
    const a = await w.open('', extra);
    await exchange(a, 'start', 'ok');
    const id = await a.evaluate('controller.activeId');
    return { a, b: await w.open(id, extra), id };
}

/** Each case says what it found; the first of its two sentences is the one expected. */
const CASES = {
    'both write at the same moment': {
        expected: 'on disk: question A, reply A, question B, reply B; on screen, a reply under its question',
        async play(w, extra, pass) {
            const { a, b, id } = await twoTabs(w, extra);
            const [first, second] = pass % 2 ? [a, b] : [b, a];
            const ask = (tab) => tab.evaluate(`send(${js(tab === a ? 'question A' : 'question B')})`);
            // The same instant, or nearly: every pass sets them a few milliseconds apart.
            const asking = ask(first);
            await new Promise((resolve) => setTimeout(resolve, (pass * 3) % 17));
            await Promise.all([asking, ask(second)]);
            await Promise.all([a.waitForFunction('asked === 2'), b.waitForFunction('asked === 1')]);
            await Promise.all([a.evaluate(`say('reply A')`), b.evaluate(`say('reply B')`)]);
            await Promise.all([a.evaluate('end()'), b.evaluate('end()')]);
            await saved(a);
            const { all } = await a.evaluate(`disk(${js(id)})`);
            const shown = await (await w.open(id, extra)).evaluate('shown()');
            const kept = ['question A', 'reply A', 'question B', 'reply B'].filter((text) => all.includes(text));
            const paired = ['A', 'B'].every((x) => shown.includes(`question ${x}`) && shown.indexOf(`reply ${x}`) === shown.indexOf(`question ${x}`) + 1);
            return `on disk: ${kept.join(', ')}; on screen, ${paired ? 'a reply under its question' : shown.join(' / ')}`;
        },
    },
    'renamed in the other tab': {
        expected: 'title "My name", the reply is kept',
        async play(w, extra) {
            const { a, b, id } = await twoTabs(w, extra);
            await b.evaluate(`manager.updateTitle(${js(id)}, 'My name')`);
            await exchange(a, 'question A', 'reply A');
            const { title, all } = await a.evaluate(`disk(${js(id)})`);
            return `title "${title}", the reply is ${all.includes('reply A') ? 'kept' : 'lost'}`;
        },
    },
    'deleted in the other tab': {
        expected: 'it stays deleted, and the chat empties',
        async play(w, extra) {
            const { a, b, id } = await twoTabs(w, extra);
            await b.evaluate(`manager.delete(${js(id)})`);
            await a.evaluate(`send('question A')`);
            await a.waitForTimeout(60);
            await a.evaluate(`window.say?.('reply A'); window.end?.()`);
            await saved(a);
            const back = await b.evaluate(`disk(${js(id)})`);
            const left = await a.evaluate('shown().length + manager.conversations.length');
            return `it ${back ? 'comes back' : 'stays deleted'}, and the chat ${left ? 'goes on' : 'empties'}`;
        },
    },
    'archived in the other tab, then written in here': {
        expected: 'active again, the reply is kept',
        async play(w, extra) {
            const { a, b, id } = await twoTabs(w, extra);
            await b.evaluate(`manager.archive(${js(id)})`);
            await exchange(a, 'question A', 'reply A');
            const { archived, all } = await a.evaluate(`disk(${js(id)})`);
            return `${archived ? 'still archived' : 'active again'}, the reply is ${all.includes('reply A') ? 'kept' : 'lost'}`;
        },
    },
    'a picture sent from each tab': {
        expected: '2 files on disk; pictures drawn: 2 on coming back, 2 after a reload',
        async play(w, extra) {
            const { a, b, id } = await twoTabs(w, extra);
            for (const tab of [a, b]) {
                const before = await tab.evaluate('asked');
                await tab.evaluate(`picture().then((file) => send('a picture', [file]))`);
                await tab.waitForFunction(`asked === ${before + 1}`);
                await tab.evaluate(`say('seen'); end()`);
                await saved(tab);
            }
            // Left and opened again without a reload: from the memory of the tab.
            await b.evaluate(`controller.setConversationId(null).then(() => controller.setConversationId(${js(id)}))`);
            const back = await b.evaluate('pictures()');
            const fresh = await (await w.open(id, extra)).evaluate('pictures()');
            const { files } = await a.evaluate(`disk(${js(id)})`);
            return `${files} files on disk; pictures drawn: ${back} on coming back, ${fresh} after a reload`;
        },
    },
};

/** An older release on what this checkout wrote: opened, looked at, gone on from, and read back. */
async function beside() {
    const w = await world();
    const { a, b, id } = await twoTabs(w, '');
    await Promise.all([exchange(a, 'question A', 'reply A'), exchange(b, 'question B', 'reply B')]);
    await a.evaluate('retry()');
    await a.waitForFunction('asked === 3');
    await a.evaluate(`say('reply A, again'); end()`);
    await saved(a);
    await a.close();
    await b.close();
    const first = await w.open(id);
    const [wrote, seen] = [await first.evaluate(`disk(${js(id)})`), await first.evaluate('shown()')];
    await first.close();

    const older = await w.open(id, '&build=older');
    const same = js(await older.evaluate('shown()')) === js(seen);
    await exchange(older, 'from the older one', 'its reply');
    await older.close();
    const { all } = await (await w.open(id)).evaluate(`disk(${js(id)})`);
    await w.context.close();
    const lost = wrote.all.filter((text) => !all.includes(text));
    return `the older release shows ${same ? 'the same thread' : 'another thread'}, and what it adds leaves ${lost.length || all.length !== wrote.all.length + 2 ? `a loss: ${lost.join(', ')}` : 'nothing out'}`;
}

let failed = false;
const say = (name, expected, found) => {
    const tally = new Map();
    for (const text of found) tally.set(text, (tally.get(text) ?? 0) + 1);
    const wrong = found.filter((text) => text !== expected).length;
    failed ||= wrong > 0;
    console.log(`${wrong ? 'LOST' : 'ok  '} ${name}: ${found.length - wrong}/${found.length}`);
    for (const [text, times] of tally) if (text !== expected) console.log(`       ${times} x ${text}`);
};

console.log(`${option('ref') ?? 'this checkout'}, ${engine}, ${passes} passes`);
for (const [name, { expected, play }] of Object.entries(CASES)) {
    for (const extra of ['', '&nolocks']) {
        const found = [];
        const turns = Array.from({ length: passes }, (_, i) => i);
        // Four people at a time: enough to be quick, few enough that a tab is not starved.
        await Promise.all(Array.from({ length: 4 }, async () => {
            for (let pass = turns.shift(); pass !== undefined; pass = turns.shift()) {
                const w = await world();
                found.push(await play(w, extra, pass).catch((error) => `it broke: ${error.message.split('\n')[0]}`));
                await w.context.close();
            }
        }));
        say(name + (extra ? ', without locks' : ''), expected, found);
    }
}
if (built.older) say(`${option('beside')} beside it`, 'the older release shows the same thread, and what it adds leaves nothing out', [await beside()]);
await browser.close();
if (pageErrors.size) console.log('page errors:', [...pageErrors].join('\n  '));
process.exit(failed || pageErrors.size ? 1 : 0);
