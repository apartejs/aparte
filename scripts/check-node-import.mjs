/**
 * Node-import contract, executed.
 *
 * `@aparte/core` ships a `node` export condition pointing at a DOM-free entry, so
 * it IS importable from a server / Electron main process / SSR pass. Two things
 * used to make that invisible:
 *
 *   - nothing exercised the PUBLISHED exports map. The SSR unit test
 *     (`src/__tests__/index-node-ssr.test.ts`) imports the *source* entry through
 *     vitest, which proves the module graph is DOM-free but never resolves the
 *     `node` condition of the real package;
 *   - reading the source is actively misleading: the first condition in the map is
 *     `@aparte-workspace/source` → `src/index.ts`, the browser entry, where 17
 *     unguarded `customElements.define` calls sit. A consumer looking for "can I
 *     use this server-side?" finds the evidence against it first.
 *
 * So this runs in plain Node against the BUILT packages: it is the contract as an
 * executable statement rather than prose. Run after `pnpm build`; part of
 * `pnpm gate` and CI.
 *
 * "Run after `pnpm build`" used to be prose here too, and prose is not a precondition:
 * run standalone against a stale `dist/` this reports OK on a mistake it is designed to
 * catch — measured, not supposed. The freshness check below turns that sentence into a
 * failure with the command to fix it.
 */

import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import vm from 'node:vm';
import { bundlePublished } from './bundle-published.mjs';
import { distFreshness } from './dist-freshness.mjs';
import { reactNative } from './react-native-globals.mjs';

const checks = [];
const check = (name, fn) => checks.push({ name, fn });

const ROOT = fileURLToPath(new URL('..', import.meta.url));
/**
 * A Worker, a Cloudflare Worker, an edge route: no DOM, and no `node` condition either — their
 * bundlers resolve `worker`, `workerd` or `edge-light` alongside `browser` and `import`. Without
 * those conditions in the map the browser entry resolved there, and its first
 * `customElements.define` threw. Node always applies its own `node` condition, so it cannot be
 * made to resolve like them: this walks each published exports map the way those resolvers do,
 * in key order, for every package that ships a DOM-free entry.
 */
const DOM_FREE_RUNTIMES = {
    'a Web Worker (webpack)': ['worker', 'import', 'module', 'browser', 'default'],
    'a Cloudflare Worker (wrangler)': ['workerd', 'worker', 'browser', 'import', 'default'],
    'a Vercel edge route': ['edge-light', 'worker', 'browser', 'import', 'default'],
};

function resolveExport(entry, conditions) {
    if (typeof entry === 'string') return entry;
    for (const [key, value] of Object.entries(entry)) {
        if (!conditions.includes(key)) continue;
        const target = resolveExport(value, conditions);
        if (target) return target;
    }
    return null;
}

function packageDirs(dir) {
    const out = [];
    for (const name of readdirSync(dir)) {
        if (name === 'node_modules' || name === 'dist') continue;
        const sub = resolve(dir, name);
        if (!statSync(sub).isDirectory()) continue;
        if (existsSync(resolve(sub, 'package.json'))) out.push(sub);
        else out.push(...packageDirs(sub));
    }
    return out;
}

check('a worker, an edge route or a phone resolves the DOM-free entry wherever a package ships one', async () => {
    let seen = 0;
    for (const dir of packageDirs(resolve(ROOT, 'packages'))) {
        const pkg = JSON.parse(readFileSync(resolve(dir, 'package.json'), 'utf8'));
        for (const [entry, map] of Object.entries(pkg.exports ?? {})) {
            if (typeof map !== 'object' || !map.node) continue;
            seen++;
            const name = entry.replace(/^\./, pkg.name);
            const domFree = resolveExport(map.node, ['default']);
            for (const [where, conditions] of Object.entries(DOM_FREE_RUNTIMES)) {
                assert.equal(resolveExport(map, conditions), domFree, `${name} in ${where} must resolve ${domFree}`);
            }
            // Metro names no other condition than these two, and core is what a phone imports.
            if (pkg.name === '@aparte/core') assert.equal(resolveExport(map, ['react-native', 'import', 'default']), domFree, `${name} on a phone must resolve ${domFree}`);
            assert.notEqual(resolveExport(map, ['browser', 'import', 'default']), domFree, `${name} in a browser keeps its elements`);
        }
    }
    // Core ships three and four plugins one; a walk that finds none has stopped looking.
    assert.ok(seen >= 7, `found ${seen} DOM-free entries, expected at least 7`);
});

check('@aparte/core resolves its DOM-free node entry', async () => {
    assert.equal(typeof HTMLElement, 'undefined', 'this must run without a DOM');
    const core = await import('@aparte/core');

    // The runtime surface a server/desktop host needs.
    for (const name of ['AparteClient', 'AparteChatHost', 'aparteGlobalConfig', 'AparteMessageRepository', 'filesToAttachments']) {
        assert.ok(core[name], `@aparte/core should expose ${name} from Node`);
    }
    // …and NOT the custom elements (they extend HTMLElement).
    for (const name of ['AparteChatBubble', 'AparteComposer', 'AparteSelect']) {
        assert.equal(core[name], undefined, `${name} must not reach the Node entry`);
    }
    // Registering components server-side is a documented no-op, not a crash.
    core.registerAllComponents();
});

/**
 * Every built package this file imports is newer than the source it was built from.
 *
 * Three guards in this repo read `dist/`, and a sabotage run proved all three return a
 * clean green against a stale build. In `pnpm gate` that is harmless — `pnpm build` is
 * step 7 — but a contributor running this after an edit gets a green that means nothing
 * at all, which is worse than no check.
 *
 * The comparison is `scripts/dist-freshness.mjs`, which is also what the repo-wide
 * `pnpm check:dist-freshness` step runs. Not a second copy on purpose: mtime alone gives
 * false alarms (a `git checkout` bumps it with identical bytes, twice observed), and the
 * hash fallback that fixes that already exists once.
 */
check('every built package is newer than its source', async () => {
    // Scoped to the packages this file actually imports. `distFreshness()` with no
    // argument walks all 20 publishable packages, and a stale wrapper is not a reason
    // for THIS check to red: the message below promises that every check here reads
    // the BUILT package, and it would then be naming a build none of them read.
    const dirs = [...new Set([
        'packages/core',
        'packages/engine',
        'packages/providers/ai/openai-compat',
        ...SATELLITES.map(([, dir]) => dir),
    ])];
    const { stale } = distFreshness({ dirs });
    assert.deepEqual(
        stale,
        [],
        `${stale.length} of the ${dirs.length} package(s) this file imports have a stale dist:\n`
        + `       ${stale.join('\n       ')}\n`
        + '       Every check below reads the BUILT package, so a green here would be judging\n'
        + '       a previous build. Rebuild with `npx nx run <project>:build --skip-nx-cache`.',
    );
});

/**
 * `@aparte/core/browser` is the browser build, by name.
 *
 * `.` resolves the `node` condition and must keep doing so — that is what makes
 * `import '@aparte/core'` safe in an SSR pass. But a TEST RUNNER is Node with a DOM, so
 * vitest + jsdom took the DOM-free entry, no `<aparte-*>` upgraded, and there was no
 * supported specifier to escape to: every wrapper in this repo had to alias
 * `@aparte/core` at `../../core/src/index.ts`, reaching into another package's source.
 *
 * It is `all.js`, the root with every element that goes around a chat.
 *
 * The assertion is the throw, and that is deliberate: in a DOM-LESS Node this entry MUST
 * fail with `HTMLElement is not defined`, because that is the proof it points at the
 * entry with the elements in it. Assert only that it resolves and it could be silently
 * repointed at `dist/index.node.js` and stay green while helping nobody.
 */
check('@aparte/core/browser is the entry with the elements in it', async () => {
    assert.equal(typeof HTMLElement, 'undefined', 'this must run without a DOM');
    await assert.rejects(
        () => import('@aparte/core/browser'),
        (error) => {
            assert.match(
                String(error?.message),
                /HTMLElement is not defined/,
                'the browser entry must be the one that subclasses HTMLElement at module scope',
            );
            return true;
        },
    );
    // And the sibling that makes a test config able to compute a path to it at all.
    const resolved = createRequire(import.meta.url).resolve('@aparte/core/package.json');
    assert.ok(resolved.endsWith('package.json'), '@aparte/core/package.json must be exported');
});

/**
 * `@aparte/core/headless` is the DOM-free build, by name.
 *
 * A worker started inside a page build — `new Worker(new URL('./w.js', import.meta.url))`
 * under Vite, or under webpack's default `target: 'web'` — is resolved with the PAGE's
 * conditions (`browser`, `import`), so `.` hands it the entry with the elements, which fails
 * at its first `extends HTMLElement`. No export condition can reach that worker; a name can.
 */
check('@aparte/core/headless is the DOM-free entry, whatever the conditions', async () => {
    const pkg = JSON.parse(readFileSync(resolve(ROOT, 'packages/core/package.json'), 'utf8'));
    const domFree = resolveExport(pkg.exports['.'].node, ['default']);
    const headless = pkg.exports['./headless'];
    assert.ok(headless, '@aparte/core must export ./headless');
    assert.equal(resolveExport(headless, ['browser', 'import', 'module', 'default']), domFree, 'a worker inside a page build resolves the DOM-free entry');
    assert.equal(resolveExport(headless, ['node', 'import', 'default']), domFree, 'and so does Node');
    const core = await import('@aparte/core/headless');
    assert.ok(core.AparteClient && core.aparteGlobalConfig, 'it carries the client and the config');
    assert.equal(core.AparteChatBubble, undefined, 'and no element');
});

/**
 * A page that only writes `import '@aparte/core'` keeps its chat through its bundler, and none of what goes around one.
 *
 * Core ships a file per module, and `sideEffects` names the root alone: a bundler drops any
 * other file nothing is taken from, whatever that file does on import. So a definition that
 * moves out of the root's reach goes missing at the consumer's, with no error — the tag just
 * stays an unknown element. This bundles the built package the way an app does and counts.
 */
/** The tags an app's bundle defines, sorted. */
async function definedBy(code) {
    const { outputFiles } = await bundlePublished(code, { platform: 'browser' });
    return [...new Set([...outputFiles[0].text.matchAll(/customElements\.define\(\s*["'](aparte-[\w-]+)["']/g)].map((m) => m[1]))].sort();
}
const AROUND = ['browser', 'context', 'conversation-list', 'launcher', 'scroll-rail', 'sidebar', 'split', 'suggestions', 'views'].map((name) => `aparte-${name}`);
check('only the root of core and `/all` act on import: the root defines the chat, and brings nothing that goes around it', async () => {
    const { sideEffects } = JSON.parse(readFileSync(resolve(ROOT, 'packages/core/package.json'), 'utf8'));
    assert.deepEqual(sideEffects.filter((path) => path.endsWith('.js')), ['./dist/index.js', './dist/all.js']);
    const tags = await definedBy("import '@aparte/core';");
    assert.equal(tags.length, 14, `an app's bundle defines ${tags.length} elements: ${tags.join(', ')}`);
    assert.deepEqual(tags.filter((tag) => AROUND.includes(tag)), []);
});

/** The names an app that writes `export * from entry` gets, in a browser or on a server. */
async function namesOf(entry, platform) {
    const { metafile } = await bundlePublished(`export * from '${entry}';`, { platform, external: ['@aparte/engine'] });
    return Object.values(metafile.outputs)[0].exports;
}

check('@aparte/core/all is the root, name for name, and what goes around a chat too', async () => {
    assert.deepEqual((await namesOf('@aparte/core/all', 'browser')).sort(), (await namesOf('@aparte/core', 'browser')).sort());
    const [root, all] = [await definedBy("import '@aparte/core';"), await definedBy("import '@aparte/core/all';")];
    assert.deepEqual(all.filter((tag) => !root.includes(tag)), AROUND);
    // Without a page it is the entry the root is there.
    assert.equal(await import('@aparte/core/all'), await import('@aparte/core'));
});

check('@aparte/core/elements: a server and a page get the same functions, and on a server they do nothing', async () => {
    const onAServer = await import('@aparte/core/elements');
    const defines = (names) => names.filter((name) => name.startsWith('define')).sort();
    const inAPage = await namesOf('@aparte/core/elements', 'browser');
    assert.equal(defines(inAPage).length, 25, 'the 23 elements, and the two that define several');
    assert.deepEqual(defines(Object.keys(onAServer)), defines(inAPage));
    for (const name of Object.keys(onAServer)) assert.equal(onAServer[name](), undefined, `${name} does something without a page`);
});

check('@aparte/kit: importing it defines nothing, a page and a server get the same call, and a page alone hears it', async () => {
    assert.deepEqual(await definedBy("import '@aparte/kit';"), []);
    const kit = await import(pathToFileURL(resolve(ROOT, 'packages/plugins/kit/dist/index.node.js')).href);
    const [inAPage, onAServer] = [await namesOf('@aparte/kit', 'browser'), Object.keys(kit)];
    assert.deepEqual(inAPage.filter((name) => !onAServer.includes(name)).sort(), ['AparteOptgroup', 'AparteOption', 'AparteProgressSpinner', 'AparteSelect']);
    const { aparteGlobalConfig } = await import('@aparte/core');
    kit.setupAparteKit()();
    assert.equal(aparteGlobalConfig.getKit(), undefined);
});

check('an app that takes one element from @aparte/core/elements bundles that one', async () => {
    const { outputFiles } = await bundlePublished("import { defineLauncher } from '@aparte/core/elements'; defineLauncher();", { platform: 'browser' });
    const tags = [...outputFiles[0].text.matchAll(/customElements\.define\(\s*["'](aparte-[\w-]+)["']/g)].map((m) => m[1]);
    assert.deepEqual(tags, ['aparte-launcher']);
});

/**
 * Core still builds into ONE file.
 *
 * Rollup refuses to write a single file (`iife`, `umd`, an `output.file`) as soon as anything it
 * reads calls `import()`, and that is what Vite writes a worker with until its version 8: one such
 * call in core, wherever it is, stops the build of an app that has a worker or ships a widget as a
 * script. A bundle that splits says nothing of it, which is how it nearly shipped.
 */
const VITE = createRequire(resolve(ROOT, 'packages/core/package.json')).resolve('vite');
const { rollup } = await import(pathToFileURL(createRequire(VITE).resolve('rollup')).href);
/** The published file an entry of core or of engine names, and nothing for a stylesheet. */
const publishedFile = {
    name: 'published-file',
    resolveId(id, from) {
        if (id === 'app') return '\0app';
        if (id.endsWith('.css')) return '\0nothing';
        const entry = id.match(/^@aparte\/(core|engine)(?:\/(\w+))?$/);
        if (entry) return resolve(ROOT, 'packages', entry[1], 'dist', `${entry[2] ?? 'index'}.js`);
        return id.startsWith('.') ? resolve(from, '..', id) : null;
    },
};
for (const entry of ['@aparte/core', '@aparte/core/all', '@aparte/core/elements', '@aparte/core/logic', '@aparte/core/kit', '@aparte/core/drawing', '@aparte/core/icons']) {
    check(`${entry} builds into one file: a worker, a widget in a script`, async () => {
        const app = { name: 'app', load: (id) => (id === '\0app' ? `import * as all from '${entry}'; console.log(all);` : id === '\0nothing' ? '' : null) };
        const bundle = await rollup({ input: 'app', plugins: [publishedFile, app], logLevel: 'silent' });
        const { output } = await bundle.generate({ format: 'iife' });
        assert.equal(output.length, 1);
        // `drawing` is one function, and the smallest.
        assert.ok(output[0].code.length > 500, 'the bundle holds nothing: the reader went blind');
    });
}

/**
 * React Native, run.
 *
 * Metro resolves `react-native` on a phone, where nothing here ever ran: the browser entry
 * stopped at its first `customElements.define`. Each case is bundled under those conditions from
 * the published files, then EXECUTED among React Native's own globals
 * (`scripts/react-native-globals.mjs`), because what breaks there breaks when it runs.
 */
const onAPhone = { platform: 'neutral', mainFields: ['module', 'main'], conditions: ['react-native', 'import'], external: ['ai'] };

/** Run `source`, whose `go()` answers something JSON can carry; `{ value, warnings }`. */
async function onReactNative(profile, source) {
    const { outputFiles } = await bundlePublished(source, { ...onAPhone, format: 'iife', globalName: 'app' });
    const context = reactNative(profile);
    vm.runInContext(outputFiles[0].text, context);
    const value = await vm.runInContext('app.go().then((value) => JSON.stringify(value))', context);
    return { value: JSON.parse(value), warnings: [...context.warnings] };
}

const PROFILES = ['bare', 'expo'];

/** One model behind an OpenAI-compatible server, and the config that knows it. */
const PHONE_CONFIG = `
import * as logic from '@aparte/core/logic';
import { createOpenAICompatProvider } from '@aparte/provider-openai-compat';
function configure() {
    const config = new logic.AparteLogicConfig();
    config.registerAIProvider(createOpenAICompatProvider({
        id: 'x', name: 'X', baseURL: 'https://x.test/v1', isLocal: true, models: [{ id: 'm', name: 'M' }],
    }));
    config.setLocale({ ...logic.APARTE_DEFAULT_LOCALE, maxTurnsReached: 'Assez.' });
    return config;
}`;

for (const profile of PROFILES) {
    check(`React Native (${profile}): the settings, a conversation's branches, and its storage`, async () => {
        const { value, warnings } = await onReactNative(profile, `${PHONE_CONFIG}
        const at = (id, role, content) => ({ id, role, content, timestamp: 1, status: 'completed' });
        export async function go() {
            const config = configure();
            const tree = new logic.AparteMessageRepository();
            tree.addOrUpdateMessage(null, at('q', 'user', 'Hello?'));
            tree.addOrUpdateMessage('q', at('a1', 'assistant', 'One.'));
            tree.addOrUpdateMessage('q', at('a2', 'assistant', 'Two.'));
            tree.switchToBranch('a2');
            const disk = new Map();
            const storage = {
                loadAll: async () => [...disk.values()].map((saved) => JSON.parse(saved)),
                save: async (conversation) => { disk.set(conversation.id, JSON.stringify(conversation)); },
                delete: async (id) => { disk.delete(id); },
            };
            const manager = new logic.AparteConversationManager(storage);
            await manager.init();
            const { id } = await manager.createNew('Greetings');
            await manager.updateMessages(id, tree.getMessages(), tree.export());
            const reopened = new logic.AparteConversationManager(storage);
            await reopened.init();
            const saved = (await storage.loadAll()).find((one) => one.id === id);
            const back = new logic.AparteMessageRepository();
            back.import(saved.tree);
            return {
                model: config.getCurrentModel()?.id, word: config.t('maxTurnsReached'),
                listed: reopened.conversations.map((one) => one.title),
                before: tree.getMessages().map((one) => one.content), after: back.getMessages().map((one) => one.content),
                branches: back.getBranches('a2'),
            };
        }`);
        assert.deepEqual(value, {
            model: 'm', word: 'Assez.', listed: ['Greetings'],
            before: ['Hello?', 'Two.'], after: ['Hello?', 'Two.'], branches: ['a1', 'a2'],
        });
        assert.deepEqual(warnings, []);
    });

    check(`React Native (${profile}): the root is the entry without elements, and a client says there is no page`, async () => {
        const { value, warnings } = await onReactNative(profile, `
        import * as core from '@aparte/core';
        export async function go() {
            core.aparteGlobalConfig.setModelConfig({ defaultProvider: 'p', defaultModel: 'm' });
            const client = new core.AparteClient();
            client.start();
            client.stop();
            return Object.keys(core).sort();
        }`);
        assert.deepEqual(value, Object.keys(await import('@aparte/core/headless')).sort(), 'the same names as the DOM-free entry');
        assert.equal(warnings.length, 1, warnings.join('\n'));
        assert.match(warnings[0], /no page/);
    });

    check(`React Native (${profile}): the providers, the runners, compaction and the conversation controller load and start`, async () => {
        const { value } = await onReactNative(profile, `
        import * as compat from '@aparte/provider-openai-compat';
        import * as scenario from '@aparte/provider-scenario';
        import * as agUi from '@aparte/runner-ag-ui';
        import * as n8n from '@aparte/runner-n8n';
        import { setupCompaction } from '@aparte/plugin-compaction';
        import { AparteConversationController } from '@aparte/core';
        export async function go() {
            const compaction = setupCompaction();
            const nothing = () => null;
            const host = { addEventListener: nothing, removeEventListener: nothing, dispatchEvent: () => true, querySelector: nothing, closest: nothing };
            const binding = { hostId: 'chat', host, setMessages: nothing, appendMessage: nothing, getMessages: () => [], clearMessages: nothing };
            new AparteConversationController(binding).bind()();
            return [compat, scenario, agUi, n8n].map((all) => Object.keys(all).length > 0).concat(!!compaction);
        }`);
        assert.deepEqual(value, [true, true, true, true, true]);
    });
}

/**
 * A provider or a runner takes core's LOGIC, never its root: Metro keeps every module it reaches,
 * so one value imported from the root would put the whole client in a mobile app. `runner-n8n`
 * is left out: its buttons ask their question in the page.
 */
check('the providers and the AG-UI runner never reach the root of core', async () => {
    const names = ['@aparte/runner-ag-ui', '@aparte/provider-ai-sdk', '@aparte/provider-openai-compat', '@aparte/provider-scenario', '@aparte/provider-transformers'];
    for (const name of names) {
        const { metafile } = await bundlePublished(`import * as all from '${name}'; console.log(all);`, { ...onAPhone, external: ['ai', '@huggingface/transformers'] });
        const core = Object.keys(metafile.inputs).filter((path) => path.includes('packages/core/dist/'));
        assert.ok(core.some((path) => path.endsWith('/logic.js')), `${name} takes nothing from core's logic: the reader went blind`);
        assert.deepEqual(core.filter((path) => /\/dist\/index(\.node)?\.js$/.test(path)), [], `${name} reaches the root of core`);
    }
});

/** A whole turn: the loop, the transport with the fetch it is given, the provider's parser. */
const PHONE_TURN = `${PHONE_CONFIG}
import { runStreamAgent } from '@aparte/engine';
export async function go() {
    const config = configure();
    const asked = [];
    let global = 0;
    globalThis.fetch = async () => { global++; throw new Error('the global fetch was called'); };
    const given = async (url) => {
        asked.push(url);
        const lines = ['Bon', 'jour'].map((content) => 'data: ' + JSON.stringify({ choices: [{ delta: { content } }] }) + '\\n\\n');
        const body = new ReadableStream({
            start(stream) {
                for (const line of [...lines, 'data: [DONE]\\n\\n']) stream.enqueue(new TextEncoder().encode(line));
                stream.close();
            },
        });
        return { ok: true, status: 200, headers: new Headers(), body };
    };
    const transport = new logic.AparteDirectTransport({ byok: true, fetch: given });
    const { signal } = new AbortController();
    let text = '';
    let failed = null;
    await runStreamAgent({
        messageId: 'a',
        baseRequest: { modelId: 'm', messages: [{ role: 'user', content: 'Hello?' }], stream: true },
        toolLookup: () => undefined,
        signal,
        transportCall: async (request) => logic.readableToAsyncIterable(
            await transport.chat(config.getAIProvider('x'), request, undefined, { providerId: 'x', signal }), signal,
        ),
        emitter: (event) => {
            if (event.type === 'text-delta') text += event.delta;
            if (event.type === 'run-error') failed = String(event.error?.message ?? event.message);
        },
    }).catch((error) => { failed ??= String(error.message); });
    return { text, asked, global, failed };
}`;

check('React Native (expo): a whole turn, through the fetch the transport is given', async () => {
    const { value } = await onReactNative('expo', PHONE_TURN);
    assert.deepEqual(value, { text: 'Bonjour', asked: ['https://x.test/v1/chat/completions'], global: 0, failed: null });
});

/** The known limit, written down: without Expo there is no `ReadableStream` to read a reply from. */
check('React Native (bare): the same turn stops on the missing ReadableStream', async () => {
    const { value } = await onReactNative('bare', PHONE_TURN);
    assert.match(String(value.failed), /ReadableStream is not defined/);
    assert.equal(value.text, '');
});

check('@aparte/core/kit imports without a page: a server renders the app that sets it', async () => {
    const kit = await import('@aparte/core/kit');
    assert.deepEqual(Object.keys(kit).sort(), ['answersEscape', 'defineKit', 'filterGroups', 'mountedRoles']);
    const { AparteConfig } = await import('@aparte/core');
    const config = new AparteConfig();
    config.setKit(kit.defineKit({ contract: 1, name: 'server', roles: { button: () => { throw new Error('nothing is drawn here'); } } }));
    assert.equal(config.getKit().name, 'server');
    assert.deepEqual(kit.mountedRoles(), { live: 0, mounted: 0, stray: [] });
});

check('@aparte/engine imports and exposes the headless loop', async () => {
    const engine = await import('@aparte/engine');
    assert.equal(typeof engine.runStreamAgent, 'function');
});

/**
 * One endpoint, not nine: the presets are data, and an app that talks to OpenAI has no use for the
 * icon and the address of the eight others. Measured on the built package with esbuild, which keeps
 * every property of an object it is handed: that is what the entry of its own is for.
 */
check('one preset brings no other', async () => {
    const app = (lines) => bundlePublished(`${lines}\nconsole.log(createOpenAICompatProvider(preset));`, { minify: true, platform: 'browser' })
        .then(({ outputFiles }) => outputFiles[0].text);
    const one = await app("import { createOpenAICompatProvider } from '@aparte/provider-openai-compat'; import { OPENAI as preset } from '@aparte/provider-openai-compat/presets';");
    assert.ok(one.includes('api.openai.com'), 'the preset that was asked for is there');
    for (const other of ['perplexity.ai', 'bigmodel.cn', 'openrouter.ai', 'mistral.ai', 'lmstudio', 'llama.cpp']) {
        assert.ok(!one.includes(`${other}/`) && !one.includes(`name:"${other}"`), `${other} came with it`);
    }
});

check('the presets of the entry are the ones of the package, name for name', async () => {
    const [{ presets }, entry] = await Promise.all([import('@aparte/provider-openai-compat'), import('@aparte/provider-openai-compat/presets')]);
    assert.deepEqual(Object.keys(entry).sort(), Object.keys(presets).sort());
    for (const [name, preset] of Object.entries(entry)) assert.equal(presets[name], preset, name);
});

check('@aparte/provider-openai-compat is usable from Node', async () => {
    // The whole point of the friction that started this: reusing the library's
    // provider from an Electron main process instead of re-writing an adapter.
    const { createOpenAICompatProvider, presets } = await import('@aparte/provider-openai-compat');
    const provider = createOpenAICompatProvider(presets.LMSTUDIO);

    const built = provider.buildRequest({
        messages: [{ role: 'user', content: 'hello' }],
        modelId: 'some-model',
        stream: true,
    });
    // A vendor request is `{ path, body, headers }` — the transport owns the origin.
    assert.ok(built.path.startsWith('/'), 'buildRequest should produce a rooted path');
    assert.equal(built.body.model, 'some-model', 'the request must carry the model id');
    assert.deepEqual(built.body.stream_options, { include_usage: true }, 'usage must be requested');
    assert.match(provider.defaultEndpoint, /^https?:\/\//, 'the adapter carries its base URL');
    assert.equal(typeof provider.parseStream, 'function');
});

check('createAparteChatHandler answers a real Request in Node', async () => {
    // The library's SERVER api, documented for Next/Deno/Bun — exercised here in
    // actual Node (its unit test runs under jsdom).
    const { createAparteChatHandler } = await import('@aparte/core');

    const adapter = {
        id: 'mock',
        defaultEndpoint: 'https://vendor.test/v1',
        buildRequest: () => ({ path: '/chat/completions', body: { model: 'm' } }),
        authHeaders: (key) => ({ Authorization: `Bearer ${key}` }),
        parseStream: () =>
            new ReadableStream({
                start(c) {
                    c.enqueue({ type: 'text', delta: 'hi' });
                    c.enqueue({ type: 'done' });
                    c.close();
                },
            }),
    };

    const handler = createAparteChatHandler({
        providers: { mock: adapter },
        resolveKey: () => 'sk-test',
        // Required since 0.8.0 — this route spends the server's key, so an open
        // endpoint has to be written on purpose rather than left unwritten.
        authorize: () => true,
        // No network: the vendor call is stubbed.
        fetchImpl: async () => new Response(new ReadableStream({ start: (c) => c.close() }), { status: 200 }),
    });

    const res = await handler(
        new Request('http://localhost/api/chat', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ providerId: 'mock', request: { messages: [{ role: 'user', content: 'hi' }], model: 'm', stream: true } }),
        }),
    );

    assert.equal(res.status, 200);
    const lines = (await res.text()).trim().split('\n').map((l) => JSON.parse(l));
    assert.deepEqual(lines, [{ type: 'text', delta: 'hi' }, { type: 'done' }]);
});

/**
 * EVERY published package must at least IMPORT in Node — not just core.
 *
 * This guard covered core, engine and one provider. A cold audit imported all 15
 * and found two that crash outright: `@aparte/plugin-ask-user` threw
 * `SyntaxError: … does not provide an export named 'AparteElicitation'` (its barrel
 * pulls a browser-only export of core), and `@aparte/plugin-model-selector` threw
 * `ReferenceError: HTMLElement is not defined` (it subclasses HTMLElement at module
 * scope). Any SSR framework that evaluates the import on the server died — and
 * ask-user's message named `@aparte/core`, sending the reader to the wrong
 * package entirely.
 *
 * Core built an elaborate DOM-free entry and a contract test for exactly this case.
 * The satellites were simply outside it. The list below is hand-kept, so a new
 * publishable package has to be added here the day it is created — `@aparte/provider-scenario`
 * shipped uncovered for exactly that reason.
 */
const SATELLITES = [
    ['@aparte/plugin-ask-user', 'packages/plugins/ask-user'],
    ['@aparte/plugin-approval', 'packages/plugins/approval'],
    ['@aparte/plugin-compaction', 'packages/plugins/compaction'],
    ['@aparte/kit', 'packages/plugins/kit'],
    ['@aparte/plugin-titler', 'packages/plugins/titler'],
    ['@aparte/plugin-triggers', 'packages/plugins/triggers'],
    ['@aparte/plugin-triggers/commands', 'packages/plugins/triggers'],
    ['@aparte/plugin-storage-idb', 'packages/plugins/storage-idb'],
    ['@aparte/plugin-artifacts', 'packages/plugins/artifacts'],
    ['@aparte/plugin-artifacts/panel', 'packages/plugins/artifacts'],
    ['@aparte/plugin-model-selector', 'packages/plugins/model-selector'],
    ['@aparte/plugin-marked', 'packages/plugins/marked'],
    ['@aparte/plugin-marked/streaming', 'packages/plugins/marked'],
    ['@aparte/provider-openai-compat/presets', 'packages/providers/ai/openai-compat'],
    ['@aparte/plugin-shiki', 'packages/plugins/shiki'],
    ['@aparte/plugin-katex', 'packages/plugins/katex'],
    ['@aparte/plugin-katex/core', 'packages/plugins/katex'],
    ['@aparte/plugin-mermaid', 'packages/plugins/mermaid'],
    ['@aparte/plugin-mermaid/core', 'packages/plugins/mermaid'],
    ['@aparte/plugin-cards', 'packages/plugins/cards'],
    ['@aparte/plugin-cards/weather', 'packages/plugins/cards'],
    ['@aparte/plugin-cards/items', 'packages/plugins/cards'],
    ['@aparte/plugin-cards/product', 'packages/plugins/cards'],
    ['@aparte/plugin-cards/place', 'packages/plugins/cards'],
    ['@aparte/plugin-cards/stats', 'packages/plugins/cards'],
    ['@aparte/plugin-cards/order', 'packages/plugins/cards'],
    ['@aparte/plugin-cards/stock', 'packages/plugins/cards'],
    ['@aparte/plugin-cards/plan', 'packages/plugins/cards'],
    ['@aparte/plugin-cards/score', 'packages/plugins/cards'],
    ['@aparte/plugin-cards/media', 'packages/plugins/cards'],
    ['@aparte/plugin-cards/link', 'packages/plugins/cards'],
    ['@aparte/plugin-echarts', 'packages/plugins/echarts'],
    ['@aparte/plugin-echarts/core', 'packages/plugins/echarts'],
    ['@aparte/plugin-chartjs', 'packages/plugins/chartjs'],
    ['@aparte/plugin-chartjs/core', 'packages/plugins/chartjs'],
    ['@aparte/plugin-streaming-markdown', 'packages/plugins/streaming-markdown'],
    ['@aparte/plugin-subagents', 'packages/plugins/subagents'],
    ['@aparte/plugin-diff', 'packages/plugins/diff'],
    ['@aparte/plugin-terminal', 'packages/plugins/terminal'],
    ['@aparte/plugin-a2ui', 'packages/plugins/a2ui'],
    ['@aparte/plugin-speech', 'packages/plugins/speech'],
    ['@aparte/provider-ai-sdk','packages/providers/ai/ai-sdk'],
    ['@aparte/provider-scenario', 'packages/providers/ai/scenario'],
    ['@aparte/provider-transformers', 'packages/providers/ai/transformers'],
    ['@aparte/runner-ag-ui', 'packages/providers/agent/ag-ui'],
    ['@aparte/runner-n8n', 'packages/providers/agent/n8n'],
    ['@aparte/locales', 'packages/locales/all'],
    // Node-only by construction (an MCP server) — the contract here is that importing it
    // opens no network and starts no server: `createDocsMcpServer` is a factory.
    ['@aparte/docs-mcp', 'packages/tools/docs-mcp'],
];

for (const [name, dir] of SATELLITES) {
    check(`${name} imports in Node without a DOM`, async () => {
        // Imported from the PACKAGE's own directory, in a child Node, on purpose.
        // Resolving from the repo root would use the root's links and could not see
        // the package's own `exports` map — and the export condition is precisely
        // what is under test. A child process also means one crashing package
        // cannot take the rest of the run with it.
        await new Promise((resolve, reject) => {
            const child = spawn(
                process.execPath,
                ['-e', `import(${JSON.stringify(name)}).then(() => process.exit(0)).catch(e => { console.error(e.constructor.name + ': ' + e.message); process.exit(1); })`],
                { cwd: dir, stdio: ['ignore', 'ignore', 'pipe'] },
            );
            let err = '';
            child.stderr.on('data', (c) => { err += c; });
            child.on('close', (code) => {
                if (code === 0) resolve();
                else reject(new Error(err.trim().split(String.fromCharCode(10))[0] || `exit ${code}`));
            });
        });
    });
}

/**
 * The two barrels export the same VALUES, checked at runtime.
 *
 * `check-node-barrel-types.mjs` diffs the two `.d.ts` files, which is the compile half.
 * This is the other one, and it is the check that would have caught the failure that
 * actually happened: `@aparte/plugin-artifacts`'s node barrel was missing
 * `buildSafePreviewDocument` and `PREVIEW_CSP`, and a consumer importing either on a
 * server got `SyntaxError: The requested module does not provide an export named …` —
 * a hard crash at import, not a type error.
 *
 * Only packages whose BROWSER entry can be evaluated in a DOM-less Node are compared,
 * and the ones that cannot are named with their reason rather than skipped in silence:
 * a barrel that defines a custom element at module scope throws `HTMLElement is not
 * defined` here BY DESIGN — that is what having a node entry is for.
 */
const BROWSER_ONLY_VALUES = new Set([
    // Builds the artifact card: elements, and a stylesheet read.
    'artifactRenderer',
]);

for (const [name, dir] of [
    ['@aparte/plugin-artifacts', 'packages/plugins/artifacts'],
]) {
    check(`${name}: the node barrel exports the same values as the browser one`, async () => {
        const read = async (spec) => {
            const mod = await import(pathToFileURL(resolve(process.cwd(), dir, spec)).href);
            return Object.keys(mod).filter((k) => k !== 'default').sort();
        };
        const browser = await read('./dist/index.js');
        const node = await read('./dist/index.node.js');
        assert.ok(browser.length > 5, `only ${browser.length} exports read from the browser barrel`);

        const missingFromNode = browser.filter((k) => !node.includes(k) && !BROWSER_ONLY_VALUES.has(k));
        assert.deepEqual(
            missingFromNode,
            [],
            `${missingFromNode.join(', ')} exist on the browser barrel and not the node one, so `
            + 'importing them on a server is a SyntaxError at module evaluation.',
        );
        const missingFromBrowser = node.filter((k) => !browser.includes(k));
        assert.deepEqual(
            missingFromBrowser,
            [],
            `${missingFromBrowser.join(', ')} exist only on the node barrel — every browser `
            + 'consumer, which is most of them, fails to import them.',
        );
    });
}

let failed = 0;
for (const { name, fn } of checks) {
    try {
        await fn();
        console.log(`  ok   ${name}`);
    } catch (error) {
        failed++;
        console.error(`  FAIL ${name}`);
        console.error(`       ${error instanceof Error ? error.message : String(error)}`);
    }
}

if (failed > 0) {
    console.error(`\n[aparte] node-import contract broken (${failed}/${checks.length} failed).`);
    console.error('Run `pnpm build` first; if it still fails, the `node` export condition or the DOM-free entry regressed.\n');
    process.exit(1);
}
console.log(`\n[aparte] node-import contract OK (${checks.length} checks).\n`);
