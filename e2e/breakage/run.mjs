/*
 * run.mjs — thirty-six ways to break a chat, and what the chat says after each.
 *
 * Real pages, headless Chromium: gestures a person makes at the wrong moment (Stop during an
 * approval, a page closed mid-reply, a conversation left and reopened) and a parent that rewrites
 * its own list. Run by hand after a change to the transcript, the client or the saving of
 * conversations: the unit tests did not see a deleted message come back, nor a conversation erased.
 *
 *   pnpm build
 *   node e2e/breakage/run.mjs [--case <start of its name>] [--ref <version>] [--write]
 *
 * Each case plays in vanilla and in React where it means something, and ends in a sentence that is
 * compared with `expected.json`; exits 1 at a difference. `--write` records the sentences instead,
 * and `--ref` plays them on a published release.
 */
import { createRequire } from 'node:module';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { chromium } from '@playwright/test';
import { builds, esbuild, option, root } from './builds.mjs';
import { CASES } from './cases.mjs';

const EXPECTED = path.join(import.meta.dirname, 'expected.json');
if (Object.keys(CASES).length < 36) throw new Error(`36 cases expected, ${Object.keys(CASES).length} found`);

/** What both pages share: a disk, a model the case writes for, a tool that needs a yes. */
const COMMON = `
import { aparteGlobalConfig as config, AparteClient, AparteConversationManager, AparteConversationController } from '@aparte/core';
import { setupStreamingMarkdownProvider } from '@aparte/plugin-streaming-markdown';
setupStreamingMarkdownProvider();
const query = new URLSearchParams(location.search);
const read = () => JSON.parse(localStorage.conversations ?? '[]');
const write = (rows) => { localStorage.conversations = JSON.stringify(rows); };
const manager = window.manager = new AparteConversationManager({
    loadAll: async () => read(),
    save: async (c) => write([...read().filter((x) => x.id !== c.id), c]),
    delete: async (id) => write(read().filter((x) => x.id !== id)),
});
await manager.init();
const saves = !query.has('nomanager');
if (saves) config.setConversationManager(manager);
config.registerAIProvider({
    id: 'p', getMetadata: () => ({ id: 'p', name: 'P' }), getModels: () => [{ id: 'm', name: 'M' }], chat: async () => '',
    continueRequest: (request, partial) => ({ ...request, messages: [...request.messages, { role: 'assistant', content: partial }] }),
});
config.setModelConfig({ defaultProvider: 'p', defaultModel: 'm' });
window.ran = [];
config.registerTool({ name: 'pay', description: 'x', inputSchema: { type: 'object' }, needsApproval: true }, async (call) => { ran.push(call.input); return { content: 'ok' }; });
window.calls = [];
config.setTransport({ chat: async (_provider, request) => {
    const call = { asked: request.messages.map((m) => m.role[0] + ':' + (typeof m.content === 'string' ? m.content.trim() : JSON.stringify(m.content))), cut: false };
    calls.push(call);
    return new ReadableStream({
        start(out) {
            // A write to a call that was cut says nothing: the case reads the page.
            const put = (event, last) => { try { out.enqueue(event); if (last) out.close(); } catch {} };
            call.text = (delta) => put({ type: 'text', delta });
            call.tool = (id, eur) => put({ type: 'tool_use', id, name: 'pay', input: { eur } });
            call.length = () => put({ type: 'done', finishReason: 'length' }, true);
            call.done = () => put({ type: 'done' }, true);
        },
        cancel() { call.cut = true; },
    });
} });
window.said = [];
for (const name of ['start', 'done', 'error', 'aborted', 'paused', 'resumed']) {
    window.addEventListener('aparte-message-' + name, (e) => said.push([name, e.detail?.targetId]));
}
window.client = new AparteClient();
client.start();
const root = (id) => (id ? document.getElementById(id) : document);
window.fire = (id, type, detail = {}) => {
    const host = document.getElementById(id) ?? document.querySelector('[data-aparte-chat], aparte-chat');
    (host.querySelector('aparte-composer') ?? host).dispatchEvent(new CustomEvent(type, { bubbles: true, composed: true, detail: { targetId: host.id, timestamp: 1, ...detail } }));
};
window.bubbles = (id) => [...root(id).querySelectorAll('aparte-chat-bubble')];
window.text = (id, at = -1) => {
    const body = bubbles(id).at(at)?.querySelector('.aparte-message-content')?.cloneNode(true);
    if (!body) return '';
    for (const el of body.querySelectorAll('[class*=typing],[class*=waiting],[class*=indicator],.aparte-segment-tool-call')) el.remove();
    return body.textContent.replace(/\\s+/g, ' ').trim();
};
window.texts = (id) => bubbles(id).map((_, i) => text(id, i));
/** What each bubble says, and which of its versions is shown. */
window.versions = () => bubbles().map((b, i) => (text(undefined, i) + ' ' + (b.querySelector('.aparte-branch-picker')?.textContent.match(/\\d+\\s*\\/\\s*\\d+/)?.[0].replace(/\\s/g, '') ?? '')).trim());
window.lastId = () => bubbles().at(-1).getAttribute('message-id');
window.streaming = (id) => root(id).querySelector('aparte-composer').streaming;
// With the number that presses it; Approve is the word of the 1.x, which --ref plays.
window.approve = (id) => [...root(id).querySelectorAll('button')].filter((b) => /^(Allow|Approve)\\d?$/.test(b.textContent.trim()) && b.offsetParent);
window.rows = () => [...document.querySelectorAll('.aparte-segment-tool-call')].map((el) => el.dataset.status);
window.events = () => said.map(([name]) => name);
window.disk = () => read().map((c) => c.messages.map((m) => m.role[0] + ':' + ((m.segments ?? []).map((s) => (s.type === 'tool_call' ? '<' + s.status + '>' : s.content ?? '')).join('|') || m.content || '')));
window.savedId = () => read()[0]?.id ?? null;
`;

const PAGES = {
    vanilla: `
const chat = (id) => {
    const host = document.getElementById(id), view = host.viewport;
    const controller = new AparteConversationController({
        hostId: id, host,
        getMessages: () => view.getMessages(), setMessages: (m) => view.setMessages(m), appendMessage: (m) => view.appendMessage(m),
        clearMessages: () => view.clearAll(), exportTree: () => view.exportTree(), importTree: (t) => view.importTree(t),
    }, { manager });
    if (saves) controller.bind();
    return controller;
};
const two = query.has('two');
document.body.innerHTML = '<aparte-chat id="a" style="height:700px"></aparte-chat>' + (two ? '<aparte-chat id="b" style="height:700px"></aparte-chat>' : '');
window.A = 'a'; window.B = 'b';
const chats = { a: chat('a'), ...(two ? { b: chat('b') } : {}) };
window.openIn = (id, host = 'a') => chats[host].setConversationId(id);
window.unmount = () => document.getElementById('a').remove();
window.ready = true;`,
    react: `
import { createRoot } from 'react-dom/client';
import { createElement as h, useState, StrictMode } from 'react';
import { AparteChat } from '@aparte/react';
const style = { height: 700 };
function Parent() {
    const [list, setList] = useState([]);
    const [, tick] = useState(0);
    window.list = list; window.setList = setList; window.hide ??= null;
    window.filter = (hide) => { window.hide = hide; tick((n) => n + 1); };
    return h(AparteChat, { style, messages: window.hide ? list.filter((m) => !window.hide(m)) : list, onMessagesChange: setList });
}
function App() {
    const [on, setOn] = useState(true);
    window.unmount = () => setOn(false); window.mount = () => setOn(true);
    return h('div', null, on ? h(query.has('parent') ? Parent : AparteChat, { style }) : null, query.has('two') ? h(AparteChat, { style }) : null);
}
const at = document.createElement('div');
document.body.append(at);
createRoot(at).render(query.has('strict') ? h(StrictMode, null, h(App)) : h(App));
window.names = () => { [window.A, window.B] = [...document.querySelectorAll('[data-aparte-chat]')].map((x) => x.id); return Boolean(window.A); };
window.openIn = (id, host) => window.dispatchEvent(new CustomEvent('aparte-conversation-select', { detail: { id, ...(host ? { targetId: host } : {}) } }));
window.ready = true;`,
};

const dist = builds(['core', 'engine', 'react'], option('ref'));
const own = builds(['plugin-streaming-markdown']);
const app = createRequire(path.join(root, 'apps/examples/react/package.json'));
const dir = (name) => path.dirname(app.resolve(name));
const css = readFileSync(`${dist.core}/index.css`, 'utf8');
const scripts = Object.fromEntries(await Promise.all(Object.entries(PAGES).map(async ([kit, page]) => {
    const out = await esbuild.build({
        stdin: { contents: COMMON + page, resolveDir: root, loader: 'js' },
        bundle: true, format: 'esm', target: 'es2022', write: false, logLevel: 'error', loader: { '.css': 'empty' },
        define: { 'process.env.NODE_ENV': '"development"' },
        alias: {
            '@aparte/core/logic': `${dist.core}/logic.js`, '@aparte/core/elements': `${dist.core}/elements.js`, '@aparte/core': `${dist.core}/index.js`, '@aparte/engine': `${dist.engine}/index.js`,
            '@aparte/react': `${dist.react}/index.js`, '@aparte/plugin-streaming-markdown': `${own['plugin-streaming-markdown']}/index.js`,
            react: dir('react'), 'react-dom': dir('react-dom'),
        },
    });
    return [kit, out.outputFiles[0].text];
})));

const browser = await chromium.launch({ headless: true });

/** One case, in a browser of its own; what it noted, as one sentence. */
async function play({ run, query = '' }, kit) {
    const context = await browser.newContext({ viewport: { width: 1000, height: 1500 } });
    const notes = [];
    const errors = [];
    await context.route('http://breakage.test/**', (route) => (route.request().url().includes('/page.js')
        ? route.fulfill({ contentType: 'text/javascript', body: scripts[kit] })
        : route.fulfill({ contentType: 'text/html', body: `<!doctype html><meta charset=utf-8><style>${css}</style><body><script type=module src=/page.js></script>` })));
    const t = {
        kit,
        open: async () => {
            const page = await context.newPage();
            page.on('pageerror', (error) => errors.push(error.message.slice(0, 140)));
            await page.goto(`http://breakage.test/?${query}`);
            await page.waitForFunction('window.ready && (!window.names || names())');
            await page.waitForTimeout(150);
            return page;
        },
        note: (what, value) => notes.push(`${what}: ${typeof value === 'string' ? value : JSON.stringify(value)}`),
    };
    try {
        await run(t);
    } catch (error) {
        notes.push(`IT BROKE: ${String(error.message).split('\n')[0].slice(0, 160)}`);
    }
    if (errors.length) notes.push(`page errors: ${JSON.stringify(errors)}`);
    await context.close();
    return notes.join('; ');
}

const only = option('case');
const turns = Object.entries(CASES)
    .filter(([name]) => !only || name.startsWith(only))
    .flatMap(([name, one]) => (one.kits ?? ['vanilla', 'react']).map((kit) => ({ key: `${name} (${kit})`, one, kit })));
if (turns.length === 0) throw new Error(`no case starts with "${only}"`);
const found = {};
const waiting = [...turns];
// Four at a time: enough to be quick, few enough that a page is not starved.
await Promise.all(Array.from({ length: 4 }, async () => {
    for (let turn = waiting.shift(); turn; turn = waiting.shift()) found[turn.key] = await play(turn.one, turn.kit);
}));
await browser.close();

const expected = JSON.parse(readFileSync(EXPECTED, 'utf8'));
if (process.argv.includes('--write')) {
    for (const { key } of turns) expected[key] = found[key];
    writeFileSync(EXPECTED, `${JSON.stringify(expected, null, 2)}\n`);
    console.log(`${turns.length} pages written to expected.json`);
} else {
    const wrong = turns.filter(({ key }) => found[key] !== expected[key]);
    for (const { key } of wrong) console.log(`${key}\n  expected ${expected[key]}\n  found    ${found[key]}\n`);
    console.log(`${option('ref') ?? 'this checkout'}: ${turns.length - wrong.length} of ${turns.length} pages as expected`);
    process.exit(wrong.length ? 1 : 0);
}
