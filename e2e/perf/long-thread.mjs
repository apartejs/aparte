/*
 * long-thread.mjs — what a streamed reply costs at the end of a long conversation.
 *
 * 500 messages, then one reply of 2,000 chunks, in Chromium: how long the thread takes to load and
 * the reply to stream, on two builds of core, their passes alternated. Run by hand; it judges
 * nothing in CI, since a millisecond there means little.
 *
 *   pnpm build
 *   node e2e/perf/long-thread.mjs <dist of core, before> [dist of core, after] [passes]
 *
 * "After" is this checkout's `packages/core/dist` when left out. For "before", copy that folder
 * aside before the change. React draws through this checkout's wrapper on both sides.
 */
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { chromium } from '@playwright/test';

const root = path.resolve(import.meta.dirname, '../..');
const [before, after = path.join(root, 'packages/core/dist'), passes = '7'] = process.argv.slice(2);
if (!before) {
    console.error('usage: node e2e/perf/long-thread.mjs <dist of core, before> [dist of core, after] [passes]');
    process.exit(1);
}
const MESSAGES = 500;
const CHUNKS = 2000;

const esbuild = createRequire(path.join(root, 'packages/core/package.json'))('esbuild');
const reactExample = createRequire(path.join(root, 'apps/examples/react/package.json'));
const folderOf = (name) => path.dirname(reactExample.resolve(`${name}/package.json`));
const dist = (dir) => path.join(root, 'packages', dir, 'dist/index.js');

const SHARED = `
import { aparteGlobalConfig as config, AparteClient } from '@aparte/core';
import { setupMarkedProvider } from '@aparte/plugin-marked';
import { setupStreamingMarkdownProvider } from '@aparte/plugin-streaming-markdown';
setupMarkedProvider(); setupStreamingMarkdownProvider();
const yieldOnce = () => new Promise((resolve) => { const c = new MessageChannel(); c.port1.onmessage = () => resolve(); c.port2.postMessage(0); });
config.registerAIProvider({ id: 'p', getMetadata: () => ({ id: 'p', name: 'P' }), getModels: () => [{ id: 'm', name: 'M' }], chat: async () => '' });
config.setModelConfig({ defaultProvider: 'p', defaultModel: 'm' });
config.setTransport({ chat: async () => new ReadableStream({ async start(out) {
    for (let i = 0; i < ${CHUNKS}; i++) {
        out.enqueue({ type: 'text', delta: i % 40 === 39 ? 'end.\\n\\n' : 'word' + (i % 7) + ' ' });
        if (i % 20 === 19) await yieldOnce();
    }
    out.enqueue({ type: 'done' });
    out.close();
} }) });
new AparteClient({ config }).start();
const frame = () => new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0)));
const bubbles = () => document.querySelectorAll('aparte-chat-bubble');
window.bench = async () => {
    const thread = Array.from({ length: ${MESSAGES} }, (_, i) => ({
        id: 'm' + i, role: i % 2 ? 'assistant' : 'user', timestamp: 1 + i,
        content: i % 2 ? 'Answer **' + i + '** with some text.\\n\\n- one\\n- two' : 'Question ' + i,
    }));
    let from = performance.now();
    window.show(thread);
    while (bubbles().length < ${MESSAGES}) await frame();
    await frame();
    const load = performance.now() - from;
    const done = new Promise((resolve) => window.addEventListener('aparte-message-done', resolve, { once: true }));
    from = performance.now();
    document.querySelector('aparte-composer').dispatchEvent(new CustomEvent('aparte-send', { bubbles: true, composed: true, detail: { content: 'go', timestamp: Date.now() } }));
    await done; await frame(); await frame();
    return { load, stream: performance.now() - from, words: bubbles()[${MESSAGES + 1}].textContent.length };
};
`;
const PAGES = {
    vanilla: `${SHARED}
        document.body.innerHTML = '<aparte-chat style="height: 800px"></aparte-chat>';
        window.show = (thread) => document.querySelector('aparte-chat').viewport.setMessages(thread);
        window.ready = true;`,
    react: `${SHARED}
        import { createRoot } from 'react-dom/client';
        import { createElement, useState } from 'react';
        import { AparteChat } from '@aparte/react';
        function App() {
            const [messages, setMessages] = useState([]);
            window.show = setMessages;
            return createElement('div', { style: { height: 800 } }, createElement(AparteChat, { messages }));
        }
        createRoot(document.body.appendChild(document.createElement('div'))).render(createElement(App));
        window.ready = true;`,
};

async function bundle(contents, core) {
    const out = await esbuild.build({
        stdin: { contents, resolveDir: root, loader: 'js' },
        bundle: true, minify: true, write: false, format: 'iife', platform: 'browser', logLevel: 'error',
        define: { 'process.env.NODE_ENV': '"production"' }, loader: { '.css': 'empty' },
        alias: {
            '@aparte/core/elements': path.resolve(core, 'elements.js'), '@aparte/core': path.resolve(core, 'index.js'), '@aparte/engine': dist('engine'), '@aparte/react': dist('wrappers/react'),
            '@aparte/plugin-marked': dist('plugins/marked'), '@aparte/plugin-streaming-markdown': dist('plugins/streaming-markdown'),
            react: folderOf('react'), 'react-dom': folderOf('react-dom'),
        },
    });
    // A build from before the look had a package holds it in core's own sheet.
    const here = path.resolve(core) === path.dirname(dist('core'));
    const sheet = path.join(here ? path.dirname(dist('plugins/kit')) : path.resolve(core), 'index.css');
    return { js: out.outputFiles[0].text, css: readFileSync(sheet, 'utf8') };
}

const sorted = (values) => [...values].sort((a, b) => a - b);
const say = (values) => {
    const s = sorted(values);
    return `${s[s.length >> 1].toFixed(0)} ms (${s[0].toFixed(0)}-${s.at(-1).toFixed(0)})`;
};

const browser = await chromium.launch({ headless: true });
for (const [name, contents] of Object.entries(PAGES)) {
    const builds = { before: await bundle(contents, before), after: await bundle(contents, after) };
    const got = { before: [], after: [] };
    for (let i = 0; i < Number(passes); i++) {
        for (const side of i % 2 ? ['after', 'before'] : ['before', 'after']) {
            const page = await browser.newPage({ viewport: { width: 1000, height: 900 } });
            page.on('pageerror', (error) => console.log(name, side, error.message));
            await page.route('http://bench.test/**', (route) => route.fulfill({
                contentType: 'text/html', body: `<!doctype html><style>${builds[side].css}</style><body></body>`,
            }));
            await page.goto('http://bench.test/');
            await page.addScriptTag({ content: builds[side].js });
            await page.waitForFunction('window.ready');
            got[side].push(await page.evaluate('bench()'));
            await page.close();
        }
    }
    for (const side of ['before', 'after']) {
        console.log(`${name.padEnd(8)} ${side.padEnd(7)} load ${MESSAGES}: ${say(got[side].map((r) => r.load))} | stream ${CHUNKS}: ${say(got[side].map((r) => r.stream))} | ${got[side][0].words} characters`);
    }
}
await browser.close();
