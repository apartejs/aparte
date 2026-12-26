/* global window, document, File, atob, WheelEvent, Event, getComputedStyle, requestAnimationFrame */
/*
 * scenes.mjs — what a sheet is judged on: the chat, its panels, its list, its launcher, and what a
 * person does to them. Shared by `sheet-shots.mjs`, `sheet-diff.mjs` and `tests/kit-sheet.spec.ts`,
 * so the three see the same thing.
 */
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '../..');
const PARTS = readFileSync(path.join(import.meta.dirname, 'parts.html'), 'utf8');
/** When every message was written. */
export const AT = 1766400000000;
export const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

/** Each runs in the page, with core's exports as `window.A`. */
export const SCENES = {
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
        const bytes = Uint8Array.from(atob(png.split(',')[1]), (c) => c.charCodeAt(0));
        chat.querySelector('aparte-composer').addAttachments([new File(['x'], 'a.txt', { type: 'text/plain' }), new File([bytes], 'b.png', { type: 'image/png' })]);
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
            options: [{ value: 'x', label: 'Option X', recommended: true }, { value: 'y', label: 'Option Y' }] } }).catch(() => {});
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
        // Our kit's class, or the browser's own button in the same place.
        document.querySelector('.aparte-conv-item__more, .aparte-conv-item__menu button').click();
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
    parts: (_png, _at, parts) => { document.body.innerHTML = parts; },
    prose: (_png, at) => {
        document.body.innerHTML = '<div style="width:900px;height:760px"><aparte-chat></aparte-chat></div>';
        const thread = document.querySelector('aparte-chat-viewport');
        const reply = (id, content) => thread.appendMessage({ id, role: 'assistant', timestamp: at, content: '', segments: [{ id: `${id}-s`, type: 'text', content }] });
        thread.appendMessage({ id: 'u1', role: 'user', content: 'Everything a reply may hold', timestamp: at });
        reply('r1', 'Text');
        // What a Markdown provider writes, written by hand: core alone draws the text as it is.
        document.querySelector('.aparte-segment-content').innerHTML = '<h1>One</h1><h2>Two</h2><h3>Three</h3><h4>Four</h4><p>A paragraph with <code>code</code> and <a href="#x">a link</a>.</p><p>Another.</p>'
            + '<ul><li>first</li><li>second</li></ul><blockquote><p>A quote</p></blockquote><hr><table><thead><tr><th>Name</th><th>Price</th></tr></thead><tbody><tr><td>Tea</td><td>4</td></tr><tr><td>Milk</td><td>2</td></tr></tbody></table><pre><code>const a = 1;</code></pre>';
    },
    waiting: (_png, at) => {
        document.body.innerHTML = '<div style="width:900px;height:760px"><aparte-chat></aparte-chat></div>';
        const thread = document.querySelector('aparte-chat-viewport');
        thread.appendMessage({ id: 'u1', role: 'user', content: 'A question', timestamp: at });
        thread.appendMessage({ id: 'r1', role: 'assistant', timestamp: at, content: '', streaming: true });
        document.querySelector('.aparte-waiting')?.removeAttribute('hidden');
    },
    'beside the thread': async (_png, at) => {
        document.body.innerHTML = '<div style="width:1000px;height:500px"><div class="aparte-app-shell"><aparte-sidebar><div class="aparte-sidebar__body"><aparte-conversation-list active-id="1"></aparte-conversation-list></div></aparte-sidebar>'
            + '<div class="aparte-app-shell__main"><aparte-chat></aparte-chat></div></div></div><aparte-context variant="ring" window="1000" used="400"></aparte-context>';
        const list = document.querySelector('aparte-conversation-list');
        list.conversations = [{ id: '1', title: 'The open one', updatedAt: at }, { id: '2', title: 'Two', updatedAt: at }];
        list.activeId = '1';
        const thread = document.querySelector('aparte-chat-viewport');
        for (let i = 0; i < 10; i++) thread.appendMessage({ id: `m${i}`, role: i % 2 ? 'assistant' : 'user', timestamp: at, content: `Message ${i} ${'word '.repeat(40)}` });
        document.querySelector('aparte-chat').append(document.createElement('aparte-scroll-rail'));
        await new Promise((done) => setTimeout(done, 200));
    },
    split: () => {
        document.body.innerHTML = '<div style="width:900px;height:500px"><aparte-split><section><h2>Left</h2><p>One</p><p>Two</p></section><section><h2>Right</h2><p>One</p><p>Two</p></section></aparte-split></div>';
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
export const STATES = {
    'reply hovered': (page) => page.locator('.aparte-message').last().hover(),
    'action hovered': (page) => page.locator('.aparte-action-bar button').first().hover({ force: true }),
    copied: async (page) => { await page.locator('[data-action="copy"]').last().click({ force: true }); await page.waitForTimeout(80); },
    'thumb up': async (page) => { await page.locator('[data-action="feedback-positive"]').last().click({ force: true }); await page.mouse.move(2, 2); await page.waitForTimeout(80); },
    'edit opened': async (page) => { await page.locator('[data-action="edit"]').first().click({ force: true }); await page.waitForTimeout(80); },
    typed: async (page) => { await page.locator('aparte-composer [contenteditable]').first().click(); await page.keyboard.type('abc'); await page.waitForTimeout(60); },
};

const esbuild = createRequire(path.join(root, 'packages/core/package.json'))('esbuild');

/** Core with every element: `/all`, which a build older than the 2.0 does not have, since its root was that. */
const rootOf = (dist) => [path.join(dist, 'all.js'), path.join(dist, 'index.js')].find((file) => existsSync(file));

/** Our kit beside it, set as an app sets it. Before the 2.0 the root of core brought it. */
const KIT = { '@aparte/kit': path.join(root, 'packages/plugins/kit/dist/index.js'), '@aparte/core/headless': path.join(root, 'packages/core/dist/index.node.js'), '@aparte/core/kit': path.join(root, 'packages/core/dist/kit.js') };
const WEARS_IT = "import { setupAparteKit } from '@aparte/kit'; setupAparteKit();";

/** One build of core, as a script that leaves it on the page as `window.A`. */
export async function coreInPage(core = path.join(root, 'packages/core/dist'), engine = path.join(root, 'packages/engine/dist')) {
    const brings = existsSync(path.join(core, 'roles/aparte-kit.js'));
    const made = await esbuild.build({
        stdin: { contents: `import * as A from '@aparte/core'; window.A = A; ${brings ? '' : WEARS_IT}`, resolveDir: root, loader: 'js' },
        bundle: true, format: 'iife', write: false, target: 'es2022', logLevel: 'error', loader: { '.css': 'empty' },
        alias: { ...(brings ? {} : { ...KIT, '@aparte/core/headless': path.join(core, 'index.node.js'), '@aparte/core/kit': path.join(core, 'kit.js') }), '@aparte/core': rootOf(core), '@aparte/engine': path.join(engine, 'index.js') },
    });
    return made.outputFiles[0].text;
}

/** The same, with cards of `@aparte/plugin-cards` as `window.cards`, by name. */
export async function cardsInPage(names) {
    const dist = path.join(root, 'packages/plugins/cards/dist');
    const made = await esbuild.build({
        stdin: { contents: `import * as A from '@aparte/core'; ${names.map((name) => `import * as ${name} from '@aparte/plugin-cards/${name}';`).join(' ')} window.A = A; window.cards = { ${names.join(', ')} }; ${WEARS_IT}`, resolveDir: root, loader: 'js' },
        bundle: true, format: 'iife', write: false, target: 'es2022', logLevel: 'error', loader: { '.css': 'empty' },
        alias: {
            ...Object.fromEntries(names.map((name) => [`@aparte/plugin-cards/${name}`, path.join(dist, `${name}.js`)])),
            ...KIT, '@aparte/core/icons': path.join(root, 'packages/core/dist/icons.js'),
            '@aparte/core': rootOf(path.join(root, 'packages/core/dist')), '@aparte/engine': path.join(root, 'packages/engine/dist/index.js'),
        },
    });
    return made.outputFiles[0].text;
}

/** The same, with the plugins that draw buttons of their own, and `defineKit` for a kit of the page's: each in `window`, by name. */
export async function pluginsInPage() {
    const dist = (name, file) => path.join(root, 'packages', name, 'dist', `${file}.js`);
    const from = {
        ...KIT, '@aparte/core/icons': dist('core', 'icons'),
        '@aparte/plugin-artifacts/panel': dist('plugins/artifacts', 'panel'), '@aparte/plugin-artifacts': dist('plugins/artifacts', 'index'),
        '@aparte/plugin-diff': dist('plugins/diff', 'index'), '@aparte/plugin-subagents': dist('plugins/subagents', 'index'), '@aparte/plugin-triggers': dist('plugins/triggers', 'index'),
        ...Object.fromEntries(['media', 'place', 'product'].map((name) => [`@aparte/plugin-cards/${name}`, dist('plugins/cards', name)])),
        '@aparte/core': dist('core', 'all'), '@aparte/engine': dist('engine', 'index'),
    };
    const names = { A: '@aparte/core', kits: '@aparte/core/kit', artifacts: '@aparte/plugin-artifacts', panel: '@aparte/plugin-artifacts/panel', diff: '@aparte/plugin-diff', subagents: '@aparte/plugin-subagents', triggers: '@aparte/plugin-triggers', media: '@aparte/plugin-cards/media', place: '@aparte/plugin-cards/place', product: '@aparte/plugin-cards/product' };
    const made = await esbuild.build({
        stdin: { contents: `${Object.entries(names).map(([name, at]) => `import * as ${name} from '${at}';`).join(' ')} Object.assign(window, { ${Object.keys(names).join(', ')} }); ${WEARS_IT}`, resolveDir: root, loader: 'js' },
        bundle: true, format: 'iife', write: false, target: 'es2022', logLevel: 'error', loader: { '.css': 'empty' }, alias: from,
    });
    return made.outputFiles[0].text;
}

/**
 * `e2e/kit/places.ts` and the plugins it draws, as a script for a page of `e2e/kit/realchat.ts`: from
 * their sources, on the core that page already runs, so no kit app has to know them.
 */
export async function placesInPage() {
    const made = await esbuild.build({
        entryPoints: [path.join(root, 'e2e/kit/places.ts')], bundle: true, format: 'iife', write: false, target: 'es2022', logLevel: 'error',
        conditions: ['@aparte-workspace/source'],
        plugins: [{
            name: 'the-core-of-the-page',
            setup(build) {
                build.onResolve({ filter: /^@aparte\/core(\/logic)?$/ }, () => ({ path: 'core', namespace: 'page' }));
                build.onLoad({ filter: /.*/, namespace: 'page' }, () => ({ contents: 'module.exports = window.realchat.core;' }));
                // Vite's way to read a sheet as text, which is how a plugin carries its own.
                build.onResolve({ filter: /\.css\?raw$/ }, (at) => ({ path: path.join(at.resolveDir, at.path.slice(0, -4)), namespace: 'sheet' }));
                build.onLoad({ filter: /.*/, namespace: 'sheet' }, (at) => ({ contents: readFileSync(at.path, 'utf8'), loader: 'text' }));
            },
        }],
    });
    return made.outputFiles[0].text;
}

/**
 * Nothing that moves, and every bubble drawn: one off the screen keeps the size it had when it was
 * last drawn, or 320px when it never was, so its height would say when it was read and not under
 * which sheet. Whether a sheet hides it (`content-visibility`) is therefore not compared, nor what it
 * counts for then: the thread itself writes that on a message for the frame it takes to measure it.
 */
const STILL = 'html{background:var(--aparte-bg)}*,*::before,*::after{caret-color:transparent!important;animation:none!important;transition:none!important}aparte-chat-bubble{content-visibility:visible!important;contain-intrinsic-size:none!important}';

/** Draw a scene on an empty page, under one sheet; `setSheet` puts another in its place. With `kit: false` the browser's own elements draw. */
export async function drawScene(page, js, css, scene, { kit = true } = {}) {
    await page.setContent(`<!doctype html><style>${STILL}</style><style id="sheet"></style><body></body>`);
    await setSheet(page, css);
    await page.addScriptTag({ content: js });
    if (!kit) await page.evaluate(() => window.A.aparteGlobalConfig.setKit(null));
    await page.evaluate(`(${SCENES[scene].toString()})(${[PNG, AT, PARTS].map((given) => JSON.stringify(given)).join(', ')})`);
    await page.waitForTimeout(250);
    // A panel refuses the pointer while a double click could still land on it.
    await page.waitForFunction(() => ![...document.querySelectorAll('.aparte-elic-body, .aparte-elic-options')]
        .some((el) => getComputedStyle(el).pointerEvents === 'none'));
}

/** Give the page another sheet, and let what measures the page answer it. */
export const setSheet = (page, css) => page.evaluate(async (text) => {
    document.getElementById('sheet').textContent = text;
    for (let i = 0; i < 3; i++) await new Promise((done) => requestAnimationFrame(done));
}, css);

/** Every computed style of every element, and of what it draws before and after itself. */
export const readStyles = (page) => page.evaluate(() => {
    const read = (el, pseudo) => {
        const style = getComputedStyle(el, pseudo);
        if (pseudo && (style.content === 'none' || style.content === 'normal')) return null;
        const all = {};
        for (const name of style) if (!name.startsWith('--')) all[name] = style.getPropertyValue(name);
        return all;
    };
    return [...document.body.querySelectorAll('*:not(svg *)')].map((el) => {
        const classes = (el.getAttribute('class') ?? '').trim().split(/\s+/).filter(Boolean);
        return { name: [el.localName, ...classes].join('.'), styles: { '': read(el), '::before': read(el, '::before'), '::after': read(el, '::after') } };
    });
});

/** What differs from one reading to the other: `button.aparte-btn::before { color: a -> b }`. */
export function styleChanges(before, after) {
    if (before.length !== after.length) return [`${before.length} elements became ${after.length}`];
    return before.flatMap((was, i) => Object.keys(was.styles).flatMap((pseudo) => {
        const [a, b] = [was.styles[pseudo] ?? {}, after[i].styles[pseudo] ?? {}];
        const moved = Object.keys({ ...a, ...b }).filter((name) => a[name] !== b[name]);
        return moved.length ? [`${was.name}${pseudo} { ${moved.slice(0, 4).map((name) => `${name}: ${a[name]} -> ${b[name]}`).join('; ')}${moved.length > 4 ? `; and ${moved.length - 4} more` : ''} }`] : [];
    }));
}
