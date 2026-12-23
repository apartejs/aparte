#!/usr/bin/env node
/*
 * Writes the conversations that published releases of aparté saved, for
 * `packages/core/src/conversations/__tests__/old-saves-still-open.test.ts`:
 *
 *   node scripts/gen-saved-corpus.mjs                 # the three of the corpus
 *   node scripts/gen-saved-corpus.mjs 1.21.0          # one more, or one again
 *
 * Run by hand, once per release worth keeping, never in CI: a file here is what a person's
 * browser holds, and rewriting it with newer code would be testing the code against itself.
 *
 * Each version is installed from npm in a temp directory and plays one story in jsdom, as an
 * app does — `<aparte-chat>`, `AparteClient`, the manager and the controller — with an adapter
 * that keeps what it is handed. Ids and times are fixed, so a second run writes the same file.
 */
import { execFileSync, execSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

// The page's globals, which openWindow() puts there.
/* global document, CustomEvent, DOMException, File, FileReader */

const SELF = fileURLToPath(import.meta.url);
const OUT = resolve(dirname(SELF), '../packages/core/src/conversations/__fixtures__');
const VERSIONS = ['1.0.0', '1.10.0', '1.20.0'];
const PLAY = '--play';

if (process.argv[2] === PLAY) await play(process.argv[3], process.argv[4]);
else {
    const versions = process.argv.slice(2);
    mkdirSync(OUT, { recursive: true });
    for (const version of versions.length ? versions : VERSIONS) {
        if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error(`not a version: ${version}`);
        const dir = mkdtempSync(join(tmpdir(), 'aparte-corpus-'));
        try {
            writeFileSync(join(dir, 'package.json'), '{ "private": true }\n');
            execSync(`npm install --no-audit --no-fund --silent @aparte/core@${version} @aparte/engine@${version} @aparte/plugin-compaction@${version}`, { cwd: dir, stdio: 'inherit', windowsHide: true });
            const file = join(OUT, `saved-by-${version}.json`);
            execFileSync(process.execPath, [SELF, PLAY, dir, file], { stdio: 'inherit', windowsHide: true });
            console.log(`[saved-corpus] ${file}`);
        } finally {
            rmSync(dir, { recursive: true, force: true });
        }
    }
}

/** The page: jsdom's globals over Node's, the few it lacks, a clock and ids that never vary. */
function openWindow() {
    const { JSDOM } = createRequire(import.meta.url)('jsdom');
    const { window } = new JSDOM('<!doctype html><html><body></body></html>', { url: 'http://localhost/', pretendToBeVisual: true });
    const own = new Set(['window', 'self', 'document', 'navigator', 'location', 'Event', 'CustomEvent', 'EventTarget', 'MouseEvent',
        'KeyboardEvent', 'File', 'Blob', 'FormData', 'AbortController', 'AbortSignal', 'localStorage', 'sessionStorage']);
    for (const key of Object.getOwnPropertyNames(window)) {
        if (key in globalThis && !own.has(key)) continue;
        Object.defineProperty(globalThis, key, { value: window[key], configurable: true, writable: true });
    }
    globalThis.window = globalThis;
    for (const name of ['addEventListener', 'removeEventListener', 'dispatchEvent', 'getComputedStyle']) globalThis[name] = window[name].bind(window);
    class Observer { observe() {} unobserve() {} disconnect() {} takeRecords() { return []; } }
    Object.assign(globalThis, { ResizeObserver: Observer, IntersectionObserver: Observer, matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }) });
    let urls = 0;
    URL.createObjectURL = () => `blob:http://localhost/${++urls}`;
    URL.revokeObjectURL = () => undefined;

    let ids = 0;
    Object.defineProperty(globalThis.crypto, 'randomUUID', { value: () => `00000000-0000-4000-8000-${String(++ids).padStart(12, '0')}`, configurable: true });
    const clock = { now: Date.UTC(2026, 0, 1, 12) };
    Date.now = () => clock.now;
    return clock;
}

async function play(dir, file) {
    const clock = openWindow();
    const load = (name) => import(pathToFileURL(join(dir, 'node_modules/@aparte', name, 'dist/index.js')).href);
    const core = await load('core');
    const { setupCompaction } = await load('plugin-compaction');

    const later = (ms) => new Promise((done) => setTimeout(done, ms));
    async function until(what, test) {
        for (let i = 0; i < 400; i++) { if (test()) return; await later(5); }
        throw new Error(`the story stopped, waiting for: ${what}`);
    }

    // What the adapter was handed, as an app that follows the persistence guide keeps it: JSON,
    // and each file read from its `blob` first.
    let stored = null;
    const dataUrl = (blob) => new Promise((done) => { const reader = new FileReader(); reader.onload = () => done(reader.result); reader.readAsDataURL(blob); });
    async function serialise(conversation) {
        const copy = JSON.parse(JSON.stringify(conversation));
        const messages = (c) => [...c.messages, ...(c.tree?.messages ?? []).map((node) => node.message)];
        const [from, to] = [messages(conversation), messages(copy)];
        for (let i = 0; i < from.length; i++) for (const [j, attachment] of (from[i].attachments ?? []).entries()) {
            if (!attachment.blob) continue;
            delete to[i].attachments[j].blob;
            to[i].attachments[j].url = await dataUrl(attachment.blob);
        }
        return copy;
    }
    const manager = new core.AparteConversationManager({
        loadAll: async () => [],
        save: async (conversation) => { stored = await serialise(conversation); },
        delete: async () => {},
    });
    await manager.init();

    const config = new core.AparteConfig();
    config.registerAIProvider({ id: 'provider', getMetadata: () => ({ id: 'provider', name: 'Provider' }), getModels: () => [{ id: 'model', name: 'Model' }], chat: async () => '' });
    config.setModelConfig({ defaultProvider: 'provider', defaultModel: 'model' });
    config.setKeyProvider(() => 'key');
    const calls = [];
    config.setTransport({
        chat: async (_provider, _request, options) => new ReadableStream({
            start(controller) {
                calls.push((...events) => { for (const event of events) { controller.enqueue(event); if (event.type === 'done') controller.close(); } });
                options?.signal?.addEventListener('abort', () => { try { controller.error(new DOMException('Aborted', 'AbortError')); } catch { /* ended already */ } });
            },
        }),
    });
    const path = { type: 'object', properties: { path: { type: 'string' } } };
    for (const [name, result] of [['read_file', '# Notes\n\n- buy bread'], ['delete_file', 'deleted']]) {
        config.registerTool({ name, description: name, inputSchema: path, needsApproval: true }, async (call) => ({ toolCallId: call.id, content: result }));
    }
    config.setConversationManager(manager);

    const el = document.createElement('aparte-chat');
    el.id = 'chat';
    core.attachConfig(el, config);
    document.body.append(el);
    await later(20);
    const { viewport } = el;
    const client = new core.AparteClient({ config, approvalResolver: async (call) => (call.name === 'read_file' ? { approved: true } : { approved: false, reason: 'Keep it.' }) });
    client.start();
    const compaction = setupCompaction({ auto: false, keepWithoutWindow: 2, summarize: async () => 'They asked about notes.txt.' }, config);
    new core.AparteConversationController({
        hostId: 'chat', host: el,
        getMessages: () => viewport.getMessages(),
        setMessages: (messages) => viewport.setMessages(messages),
        appendMessage: (message) => viewport.appendMessage(message),
        clearMessages: (options) => viewport.clearAll(options),
        exportTree: () => viewport.exportTree(),
        importTree: (tree) => viewport.importTree(tree),
    }, { manager }).bind();

    const fire = (type, detail) => viewport.dispatchEvent(new CustomEvent(type, { bubbles: true, composed: true, detail: { targetId: 'chat', ...detail } }));
    const last = () => viewport.getMessages().at(-1);
    /** Ask, or do whatever starts a reply, and give the model's side of it: one list of events per call. */
    async function turn(start, ends, ...rounds) {
        clock.now += 60_000;
        let call = calls.length;
        start();
        for (const events of rounds) {
            await until(`call ${call + 1} to the model`, () => calls.length > call);
            clock.now += 1_000;
            calls[call++](...events);
            await later(20);
        }
        await ends?.();
        await until('the end of the reply', () => last()?.role === 'assistant' && !['pending', 'streaming'].includes(last().status));
        await later(60);
    }
    const ask = (content, files) => () => fire('aparte-send', { content, timestamp: clock.now, ...(files ? { files } : {}) });
    const retry = () => fire('aparte-retry', { messageId: last().id });
    const text = (delta) => ({ type: 'text', delta });
    const DONE = { type: 'done', usage: { inputTokens: 12, outputTokens: 5 }, finishReason: 'stop' };
    const tool = (id, name) => [{ type: 'tool_use', id, name, input: { path: 'notes.txt' } }, { type: 'done', finishReason: 'tool-calls' }];

    await turn(ask('What is in this file?', [new File(['buy bread'], 'notes.txt', { type: 'text/plain' })]), null,
        [{ type: 'thinking', delta: 'A shopping list, by the look of it.' }, text('A list with **one** thing to buy.'), DONE]);
    await turn(ask('Read it from the disk'), null, tool('call-read', 'read_file'), [text('It says: buy bread.'), DONE]);
    await turn(ask('Delete it'), null, tool('call-delete', 'delete_file'), [text('I left it where it is.'), DONE]);
    await turn(ask('Tell me a long story'), () => fire('aparte-abort', {}), [text('Once upon a time')]);
    await turn(ask('Give me a title'), null, [text('First title'), DONE]);
    await turn(retry, null, [text('Second title'), DONE]);
    await turn(retry, null, [text('Third title'), DONE]);
    await turn(ask('And a subtitle'), null, [text('A sub'), { type: 'error', message: 'The model went away.' }, { type: 'done' }]);
    clock.now += 60_000;
    const outcome = await compaction.compact('chat');
    if (!(outcome.compacted ?? outcome.ok ?? outcome.status === 'done')) throw new Error(`the compaction did nothing: ${JSON.stringify(outcome)}`);
    await later(60);
    await turn(ask('Thank you'), null, [text('You are welcome.'), DONE]);
    await later(1_500); // past any save still waiting for its turn

    if (!stored) throw new Error('nothing was saved');
    writeFileSync(file, `${JSON.stringify(stored, null, 2)}\n`);
    process.exit(0);
}
