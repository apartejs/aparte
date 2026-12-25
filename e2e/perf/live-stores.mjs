/*
 * live-stores.mjs — what a chat keeps in memory of the conversations it left.
 *
 * Each conversation shown has messages of its own, and a reply left in the middle keeps them until it
 * ends. Nothing else may: a closure that holds the one before it holds them all. Counts the live stores
 * of a real page, after a garbage collection, headless. Run by hand after a change to how a chat opens
 * a conversation. Exits 1 when more are kept than the replies still being written.
 *
 *   pnpm build
 *   node e2e/perf/live-stores.mjs
 */
import { chromium } from '@playwright/test';
import { builds, esbuild, root } from '../breakage/builds.mjs';

const PAGE = `
import { aparteGlobalConfig as config, AparteClient, AparteConversationManager, AparteConversationController } from '@aparte/core';
const rows = new Map(Array.from({ length: 10 }, (_, k) => ['c' + k, {
    id: 'c' + k, title: 'c' + k, createdAt: 1, updatedAt: 1,
    messages: Array.from({ length: 20 }, (_, i) => ({ id: k + '-' + i, role: i % 2 ? 'assistant' : 'user', content: 'word '.repeat(80), timestamp: i, status: 'completed' })),
}]));
const manager = new AparteConversationManager({ loadAll: async () => [...rows.values()], save: async (c) => { rows.set(c.id, c); }, delete: async (id) => { rows.delete(id); } });
await manager.init();
config.setConversationManager(manager);
config.registerAIProvider({ id: 'p', getMetadata: () => ({ id: 'p', name: 'P' }), getModels: () => [{ id: 'm', name: 'M' }], chat: async () => '' });
config.setModelConfig({ defaultProvider: 'p', defaultModel: 'm' });
window.ends = [];
config.setTransport({ chat: async () => new ReadableStream({ start(out) { out.enqueue({ type: 'text', delta: 'begun' }); ends.push(() => { out.enqueue({ type: 'done' }); out.close(); }); } }) });
new AparteClient().start();
document.body.innerHTML = '<aparte-chat id="chat" style="height: 600px"></aparte-chat>';
const host = document.getElementById('chat'), view = window.view = host.viewport;
const controller = window.controller = new AparteConversationController({
    hostId: 'chat', host,
    getMessages: () => view.getMessages(), setMessages: (m) => view.setMessages(m), appendMessage: (m) => view.appendMessage(m),
    clearMessages: (o) => view.clearAll(o), exportTree: () => view.exportTree(), importTree: (t) => view.importTree(t),
}, { manager });
controller.bind();
window.ask = async (id) => { await controller.setConversationId(id); host.dispatchEvent(new CustomEvent('aparte-send', { bubbles: true, detail: { content: 'go on', targetId: 'chat' } })); };
window.ready = true;`;

const dist = builds(['core', 'engine']);
const out = await esbuild.build({
    stdin: { contents: PAGE, resolveDir: root, loader: 'js' },
    bundle: true, format: 'esm', target: 'es2022', write: false, logLevel: 'error', loader: { '.css': 'empty' },
    define: { 'process.env.NODE_ENV': '"production"' },
    alias: { '@aparte/core/elements': `${dist.core}/elements.js`, '@aparte/core': `${dist.core}/index.js`, '@aparte/engine': `${dist.engine}/index.js` },
});
const browser = await chromium.launch({ headless: true });
const context = await browser.newContext();
await context.route('https://stores.test/**', (route) => (route.request().url().endsWith('.js')
    ? route.fulfill({ contentType: 'text/javascript', body: out.outputFiles[0].text })
    : route.fulfill({ contentType: 'text/html', body: '<!doctype html><meta charset=utf-8><body><script type=module src="/page.js"></script>' })));
const page = await context.newPage();
await page.goto('https://stores.test/');
await page.waitForFunction('window.ready');
const cdp = await context.newCDPSession(page);
await cdp.send('Runtime.enable');

/** Every store of messages the page still holds. */
async function stores() {
    for (let i = 0; i < 4; i++) { await cdp.send('HeapProfiler.collectGarbage'); await page.waitForTimeout(60); }
    const objectGroup = 'stores';
    const { result } = await cdp.send('Runtime.evaluate', { expression: `Object.getPrototypeOf(view[Symbol.for('aparte.chatStore.2')])`, objectGroup });
    const { objects } = await cdp.send('Runtime.queryObjects', { prototypeObjectId: result.objectId, objectGroup });
    const count = await cdp.send('Runtime.callFunctionOn', { objectId: objects.objectId, functionDeclaration: 'function () { return this.length; }', returnByValue: true });
    await cdp.send('Runtime.releaseObjectGroup', { objectGroup });
    return count.result.value;
}
const around = async (times) => { for (let i = 0; i < times; i++) await page.evaluate(`controller.setConversationId('c${i % 10}')`); await page.evaluate('controller.setConversationId(null)'); };

let failed = false;
const say = async (name, most) => {
    const kept = await stores();
    failed ||= kept > most;
    console.log(`${kept > most ? 'FAIL' : 'ok  '} ${name}: ${kept} stores, ${most} at most`);
};
await around(50);
await say('50 conversations opened', 2);
for (let i = 0; i < 10; i++) { await page.evaluate(`ask('c${i}')`); await page.waitForFunction(`ends.length === ${i + 1}`); }
await page.evaluate('controller.setConversationId(null)');
await say('10 replies going on', 12);
await page.evaluate('ends.forEach((end) => end())');
await page.waitForTimeout(300);
await say('all of them ended', 2);
await browser.close();
process.exit(failed ? 1 : 0);
