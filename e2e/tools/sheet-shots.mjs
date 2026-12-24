/* global window, document, File, OffscreenCanvas, createImageBitmap, WheelEvent, Event */
/*
 * sheet-shots.mjs — is the chat drawn as the last release drew it, to the pixel?
 *
 * The same scenes on two builds of core, in Chromium, light and dark: the last 1.x published and
 * this checkout. Run by hand; what differs is written beside, before and after.
 *
 *   npm pack @aparte/core@1 @aparte/engine@1      # in a folder of yours, then unpack both
 *   pnpm --filter @aparte/core build
 *   node e2e/tools/sheet-shots.mjs <core dist, before> <engine dist, before> <folder for the pictures>
 */
import { createRequire } from 'node:module';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { chromium } from '@playwright/test';

const root = path.resolve(import.meta.dirname, '../..');
const [coreBefore, engineBefore, out] = process.argv.slice(2);
if (!out) {
    console.error('usage: node e2e/tools/sheet-shots.mjs <core dist, before> <engine dist, before> <folder for the pictures>');
    process.exit(1);
}
mkdirSync(out, { recursive: true });
const BUILDS = {
    before: { core: path.resolve(coreBefore), engine: path.resolve(engineBefore) },
    after: { core: path.join(root, 'packages/core/dist'), engine: path.join(root, 'packages/engine/dist') },
};
const AT = 1766400000000;
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

/** Each runs in the page, with core's exports as `window.A`. */
const SCENES = {
    chat: (png, at) => {
        window.A.aparteGlobalConfig.setBubbleActions({ copy: true, retry: true, edit: true, feedback: true });
        document.body.innerHTML = '<div style="width:900px;height:760px"><aparte-chat attachments></aparte-chat></div>';
        const chat = document.querySelector('aparte-chat');
        const thread = chat.querySelector('aparte-chat-viewport');
        thread.appendMessage({ id: 'u1', role: 'user', content: 'Two files', timestamp: at, attachments: [
            { id: 'a1', name: 'photo.png', type: 'image/png', url: png }, { id: 'a2', name: 'note.pdf', type: 'application/pdf', url: 'data:,x' }] });
        thread.appendMessage({ id: 'r1', role: 'assistant', timestamp: at, content: '', segments: [
            { id: 's1', type: 'thinking', content: 'Thinking.\n\nTwo paragraphs.', collapsed: false },
            { id: 's2', type: 'text', content: 'An answer long enough to take a line or two, with some words in it.' },
            { id: 's3', type: 'code', language: 'js', content: 'const a = 1;\nconsole.log(a);' },
            { id: 's4', type: 'tool_call', status: 'resolved', toolCall: { id: 't1', name: 'search_web', arguments: { q: 'x' } }, result: 'ok' },
            { id: 's5', type: 'error', message: 'Something failed', content: 'Something failed' },
        ] });
        thread.appendMessage({ id: 'n1', role: 'assistant', kind: 'notice', content: 'A person joined', timestamp: at });
        chat.querySelector('aparte-composer').addAttachments([new File(['x'], 'a.txt', { type: 'text/plain' })]);
    },
    branches: (_png, at) => {
        window.A.aparteGlobalConfig.setBubbleActions({ copy: true, retry: true, edit: true, feedback: true });
        window.A.aparteGlobalConfig.registerAction({ id: 'x', label: 'Share', zones: ['bubble'], onClick() {} });
        document.body.innerHTML = '<div style="width:900px;height:760px"><aparte-chat></aparte-chat></div>';
        const thread = document.querySelector('aparte-chat-viewport');
        thread.appendMessage({ id: 'u1', role: 'user', content: 'A question', timestamp: at });
        thread.appendMessage({ id: 'r1', role: 'assistant', timestamp: at, content: 'The second answer' });
        document.querySelectorAll('aparte-chat-bubble')[1].setSiblingInfo?.(3, 1);
    },
    editing: async (_png, at) => {
        window.A.aparteGlobalConfig.setBubbleActions({ copy: true, edit: true });
        document.body.innerHTML = '<div style="width:900px;height:760px"><aparte-chat></aparte-chat></div>';
        document.querySelector('aparte-chat-viewport').appendMessage({ id: 'u1', role: 'user', content: 'To be edited', timestamp: at });
        await new Promise((r) => setTimeout(r, 60));
        document.querySelector('[data-action="edit"]').click();
    },
    approval: () => {
        document.body.innerHTML = '<div style="width:900px;height:760px"><aparte-chat></aparte-chat></div>';
        window.A.requestUserInput({ message: 'Run delete_file?', kind: 'approval', details: '{"path":"/tmp/x"}',
            options: [{ id: 'once', label: 'Yes, once', decision: 'approve' }, { id: 'no', label: 'No', decision: 'reject' }],
            target: document.querySelector('aparte-chat') }).catch(() => {});
    },
    questions: () => {
        document.body.innerHTML = '<div style="width:900px;height:760px"><aparte-chat></aparte-chat></div>';
        window.A.requestUserInput({ message: 'Two questions', target: document.querySelector('aparte-chat'), schema: { type: 'object', properties: {
            a: { type: 'string', title: 'Choice', oneOf: [{ const: 'x', title: 'Option X', description: 'more' }, { const: 'y', title: 'Option Y' }] },
            b: { type: 'string', title: 'In your words' } }, required: ['a', 'b'] } }).catch(() => {});
    },
    several: () => {
        document.body.innerHTML = '<div style="width:900px;height:760px"><aparte-chat></aparte-chat></div>';
        window.A.requestUserInput({ message: 'Several', target: document.querySelector('aparte-chat'), schema: { type: 'enum', multiple: true, allowOther: true,
            options: [{ value: 'x', label: 'Option X', description: 'more', recommended: true }, { value: 'y', label: 'Option Y' }] } }).catch(() => {});
    },
    one: () => {
        document.body.innerHTML = '<div style="width:900px;height:760px"><aparte-chat></aparte-chat></div>';
        window.A.requestUserInput({ message: 'Only one', target: document.querySelector('aparte-chat'), schema: { type: 'enum',
            options: [{ value: 'x', label: 'Option X' }, { value: 'y', label: 'Option Y' }] } }).catch(() => {});
    },
    shell: (_png, at) => {
        document.body.innerHTML = '<div style="width:1000px;height:760px"><div class="aparte-app-shell">'
            + '<aparte-sidebar><div class="aparte-sidebar__header"><span class="aparte-sidebar__brand">brand</span></div>'
            + '<div class="aparte-sidebar__body"><aparte-conversation-list></aparte-conversation-list></div><div class="aparte-sidebar__footer">foot</div></aparte-sidebar>'
            + '<header class="aparte-app-header"><span class="aparte-app-header__title">Title</span></header>'
            + '<div class="aparte-app-shell__main"><aparte-chat center-empty></aparte-chat></div></div></div>';
        document.querySelector('aparte-conversation-list').conversations = [
            { id: '1', title: 'A first conversation whose title is long enough to be cut', updatedAt: at }, { id: '2', title: 'Two', updatedAt: at }];
    },
    'row menu': async (_png, at) => {
        document.body.innerHTML = '<div style="width:1000px;height:760px"><div class="aparte-app-shell"><aparte-sidebar><div class="aparte-sidebar__body"><aparte-conversation-list></aparte-conversation-list></div></aparte-sidebar>'
            + '<div class="aparte-app-shell__main"><aparte-chat></aparte-chat></div></div></div>';
        document.querySelector('aparte-conversation-list').conversations = [{ id: '1', title: 'A conversation', updatedAt: at }, { id: '2', title: 'Two', updatedAt: at }];
        await new Promise((r) => setTimeout(r, 80));
        document.querySelector('.aparte-conv-item__more').click();
    },
    launcher: () => {
        document.body.innerHTML = '<aparte-launcher open heading="Help"><aparte-chat></aparte-chat></aparte-launcher>';
    },
    'launcher closed': () => {
        document.body.innerHTML = '<aparte-launcher heading="Help"><aparte-chat></aparte-chat></aparte-launcher>';
    },
    around: async () => {
        document.body.innerHTML = '<div style="width:900px;height:500px"><aparte-suggestions></aparte-suggestions><aparte-context window="1000" used="800"></aparte-context>'
            + '<aparte-select><aparte-option value="a" selected>Model A</aparte-option><aparte-option value="b">B</aparte-option></aparte-select></div>';
        document.querySelector('aparte-suggestions').suggestions = ['An idea', 'Another'];
        window.A.showToast('Hello', { tone: 'info' });
        await new Promise((r) => setTimeout(r, 60));
        document.querySelector('.aparte-context__toggle')?.click();
    },
    'open list': async () => {
        document.body.innerHTML = '<div style="width:900px;height:500px;padding-top:40px"><aparte-select searchable><aparte-option value="a" selected>Model A</aparte-option><aparte-option value="b">B</aparte-option></aparte-select></div>';
        await new Promise((r) => setTimeout(r, 60));
        document.querySelector('.aparte-select-trigger').click();
    },
    states: async (png, at) => {
        document.body.innerHTML = '<div style="width:900px;height:760px"><aparte-chat></aparte-chat></div>';
        const thread = document.querySelector('aparte-chat-viewport');
        thread.appendMessage({ id: 'u1', role: 'user', content: 'x', timestamp: at, attachments: [{ id: 'a1', name: 'photo.png', type: 'image/png', url: png }] });
        thread.appendMessage({ id: 'r1', role: 'assistant', timestamp: at, content: '', segments: [
            { id: 's4', type: 'tool_call', status: 'pending', toolCall: { id: 't1', name: 'search_web', arguments: { q: 'x' } } }] });
    },
    loading: () => {
        document.body.innerHTML = '<div style="width:900px;height:760px"><aparte-chat></aparte-chat></div>';
        document.querySelector('aparte-chat-viewport').setAttribute('loading', '');
    },
    scrolled: async (_png, at) => {
        document.body.innerHTML = '<div style="width:900px;height:500px"><aparte-chat></aparte-chat></div>';
        const thread = document.querySelector('aparte-chat-viewport');
        for (let i = 0; i < 14; i++) thread.appendMessage({ id: `m${i}`, role: i % 2 ? 'assistant' : 'user', timestamp: at, content: `Message ${i} ${'word '.repeat(60)}` });
        await new Promise((r) => setTimeout(r, 300));
        const scroller = document.querySelector('.aparte-viewport-container');
        scroller.dispatchEvent(new WheelEvent('wheel', { deltaY: -400, bubbles: true }));
        scroller.scrollTop = 0;
        scroller.dispatchEvent(new Event('scroll'));
    },
};

/** What a person does on the `branches` scene, one state each. */
const STATES = {
    'reply hovered': (page) => page.locator('.aparte-message').last().hover(),
    'action hovered': (page) => page.locator('.aparte-action-bar button').first().hover({ force: true }),
    copied: async (page) => { await page.locator('[data-action="copy"]').last().click({ force: true }); await page.waitForTimeout(80); },
    'thumb up': async (page) => { await page.locator('[data-action="feedback-positive"]').last().click({ force: true }); await page.mouse.move(2, 2); await page.waitForTimeout(80); },
    'edit opened': async (page) => { await page.locator('[data-action="edit"]').first().click({ force: true }); await page.waitForTimeout(80); },
    typed: async (page) => { await page.locator('aparte-composer [contenteditable]').first().click(); await page.keyboard.type('abc'); await page.waitForTimeout(60); },
};

const esbuild = createRequire(path.join(root, 'packages/core/package.json'))('esbuild');
for (const build of Object.values(BUILDS)) {
    const made = await esbuild.build({
        stdin: { contents: "import * as A from '@aparte/core'; window.A = A;", resolveDir: root, loader: 'js' },
        bundle: true, format: 'iife', write: false, target: 'es2022', logLevel: 'error', loader: { '.css': 'empty' },
        alias: { '@aparte/core': path.join(build.core, 'index.js'), '@aparte/engine': path.join(build.engine, 'index.js') },
    });
    build.js = made.outputFiles[0].text;
    build.css = readFileSync(path.join(build.core, 'index.css'), 'utf8');
}

const browser = await chromium.launch({ headless: true });
async function shoot(build, scene, state, dark) {
    const page = await browser.newPage({ viewport: { width: 1000, height: 800 }, colorScheme: dark ? 'dark' : 'light', reducedMotion: 'reduce' });
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.setContent('<!doctype html><style>html{background:var(--aparte-bg)}*,*::before,*::after{caret-color:transparent!important;animation:none!important;transition:none!important}</style><body></body>');
    await page.addStyleTag({ content: build.css });
    await page.addScriptTag({ content: build.js });
    await page.evaluate(`(${SCENES[scene].toString()})(${JSON.stringify(PNG)}, ${AT})`);
    await page.waitForTimeout(250);
    if (state) await STATES[state](page);
    const picture = await page.screenshot();
    await page.close();
    if (errors.length) throw new Error(errors[0]);
    return picture;
}

const comparer = await browser.newPage();
/** How many pixels differ, how many of them a person would see, and the box they are in. */
const differ = (before, after) => comparer.evaluate(async (pair) => {
    const [a, b] = await Promise.all(pair.map(async (data) => {
        const image = await createImageBitmap(await (await fetch(`data:image/png;base64,${data}`)).blob());
        const context = new OffscreenCanvas(image.width, image.height).getContext('2d');
        context.drawImage(image, 0, 0);
        return { width: image.width, data: context.getImageData(0, 0, image.width, image.height).data };
    }));
    const box = { left: Infinity, top: Infinity, right: -1, bottom: -1 };
    let pixels = 0;
    let plain = 0;
    for (let i = 0; i < a.data.length; i += 4) {
        const by = Math.max(...[0, 1, 2].map((c) => Math.abs(a.data[i + c] - b.data[i + c])));
        if (!by) continue;
        pixels++;
        if (by > 24) plain++;
        const [x, y] = [(i / 4) % a.width, Math.floor(i / 4 / a.width)];
        box.left = Math.min(box.left, x); box.right = Math.max(box.right, x);
        box.top = Math.min(box.top, y); box.bottom = Math.max(box.bottom, y);
    }
    return { pixels, plain, box };
}, [before.toString('base64'), after.toString('base64')]);

const plan = [
    ...Object.keys(SCENES).map((scene) => ({ scene, dark: false })),
    ...['chat', 'branches', 'row menu', 'open list', 'questions'].map((scene) => ({ scene, dark: true })),
    ...Object.keys(STATES).map((state) => ({ scene: 'branches', state, dark: false })),
];
let same = 0;
for (const { scene, state, dark } of plan) {
    const name = [scene, state, dark && 'dark'].filter(Boolean).join(', ');
    try {
        const [before, after] = [await shoot(BUILDS.before, scene, state, dark), await shoot(BUILDS.after, scene, state, dark)];
        const { pixels, plain, box } = await differ(before, after);
        if (!pixels) { same++; continue; }
        const file = path.join(out, name.replaceAll(/[ ,]+/g, '-'));
        writeFileSync(`${file}-before.png`, before);
        writeFileSync(`${file}-after.png`, after);
        console.log(`${name}: ${pixels} pixels, ${plain} a person would see, in ${box.left},${box.top} to ${box.right},${box.bottom}`);
    } catch (error) {
        console.log(`${name}: ${error.message.split('\n')[0]}`);
    }
}
console.log(`${same} of ${plan.length} pictures are the same to the pixel.`);
await browser.close();
