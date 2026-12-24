#!/usr/bin/env node
/*
 * The weight each published package ships, held to a budget.
 *
 * Two measures, because they answer two questions.
 *
 * A PACKAGE: every JavaScript file its `dist` ships, compressed as one block at level 9, and the
 * same for its CSS (source maps and type declarations are not shipped to a browser, so they do not
 * count). One block, because a consumer's bundler joins the files: summed one by one, the same code
 * cut in 140 modules would read as 50 KB heavier than in four. `apps/docs/src/data/size-budget.json`
 * holds the ceiling of each — beside the site's other measurements, since the performance reference
 * page publishes it. A package over its ceiling fails; so does a package with no ceiling, and a
 * ceiling for a package that no longer exists — a budget nobody reads is not a budget.
 *
 * A SCENARIO: what an app that writes these lines makes its visitor download, bundled and minified
 * by esbuild from the published files. `apps/docs/src/data/scenario-budget.json` holds two ceilings
 * for each, in bytes: `first`, what loads before anything is drawn, and `later`, what an `import()`
 * brings after it. `--explain` lists the modules a scenario's first load is made of.
 *
 * And, until 2.0 is out, THE ROLES: what the contract a UI kit is written against costs a chat that
 * has no kit: the same chat, without aparté's own look. Twice: `alone`, the chat without the list of
 * conversations, and `whole`, everything the root brings, where the list asks for a menu, a question
 * and a field. Then what a kit that mounts one component adds (`mounted`). `kit-budget.json` holds
 * what each weighed `before` the roles, and what it may take. A pull request about something else
 * moves both `before` by its own delta, up or down.
 *
 * Raising a ceiling is a decision, made in the pull request that needs it and visible in its
 * diff: rewrite the file with `--write`, which sets every ceiling to the measured size plus the
 * headroom below, and say in the PR why the package grew. A scenario's ceiling is written by hand,
 * in a commit of its own when it goes up: it is the promise made to an app, and it does not follow
 * the code. A change that makes a scenario lighter brings its ceiling down in the same commit, to the
 * measure plus 512 bytes.
 *
 * Why it exists: the startup weight of a working chat went from 88 KB to 122 KB gzip between
 * 0.19.2 and 0.32.1, one feature at a time, and nothing said so until the comparison page was
 * re-measured by hand. The site's chart measures a whole chat against other libraries, by hand;
 * this measures every package on every gate run.
 *
 * Usage (part of `pnpm gate`, after the build — it reads `dist`):
 *   node scripts/check-size-budget.mjs            check
 *   node scripts/check-size-budget.mjs --write    set the ceilings from the current build
 *   node scripts/check-size-budget.mjs --explain chat    what that scenario's first load is made of
 */
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { gzipSync } from 'node:zlib';
import { bundlePublished } from './bundle-published.mjs';
import { publishable } from './publishable.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const BUDGET = join(root, 'apps/docs/src/data/size-budget.json');
const SCENARIO_BUDGET = join(root, 'apps/docs/src/data/scenario-budget.json');
const KIT_BUDGET = join(root, 'apps/docs/src/data/kit-budget.json');
/** What `--write` adds above the measured size: room for a fix, not for a feature. */
const HEADROOM = 0.05;
const KB = 1024;

/** Every file under `dir`, recursively. */
function files(dir) {
    const out = [];
    for (const entry of readdirSync(dir)) {
        const full = join(dir, entry);
        if (statSync(full).isDirectory()) out.push(...files(full));
        else out.push(full);
    }
    return out;
}

const gzip = (contents) => gzipSync(contents, { level: 9 }).length;
/** The files as one block, the way a bundler hands them on; nothing at all weighs nothing. */
const together = (contents) => (contents.length ? gzip(Buffer.concat(contents)) : 0);

/** The gzip size of the JavaScript and the CSS under `dist`, each compressed as one block, in bytes. */
export function packageWeight(dist) {
    const all = files(dist).sort();
    const weigh = (kind) => together(all.filter((file) => kind.test(file)).map((file) => readFileSync(file)));
    return { js: weigh(/\.m?js$/), css: weigh(/\.css$/) };
}

/** An app that draws a model's reply as Markdown with the one package the guide installs. */
const CHAT = `import { aparteGlobalConfig, AparteClient, AparteDirectTransport } from '@aparte/core';
import { createOpenAICompatProvider } from '@aparte/provider-openai-compat';
import { OPENAI } from '@aparte/provider-openai-compat/presets';
import { setupStreamingMarkdownProvider } from '@aparte/plugin-streaming-markdown';
setupStreamingMarkdownProvider();
aparteGlobalConfig.registerAIProvider(createOpenAICompatProvider(OPENAI));
aparteGlobalConfig.setTransport(new AparteDirectTransport({ byok: true }));
new AparteClient().start();
document.body.innerHTML = '<aparte-chat></aparte-chat>';`;

/** The elements a chat is made of: no sidebar, no launcher, no select. */
const CHAT_ELEMENTS = ['Icon', 'Elicitation', 'Chat', 'ChatBubble', 'ChatStatus', 'ChatViewport', 'Composer', 'ComposerInput',
    'ComposerSend', 'ComposerCancel', 'ComposerAttachments', 'ComposerAddAttachment', 'ComposerAction', 'ComposerToolbar'];

/** Core's root with those elements alone: its functions, and one call for each element. */
function chatElementsRoot() {
    const elements = readFileSync(join(root, 'packages/core/dist/elements.js'), 'utf8');
    return ["export * from './packages/core/dist/index.node.js';", ...CHAT_ELEMENTS.map((name) => {
        const file = elements.match(new RegExp(`\\{ define${name} \\} from ["']\\./([^"']+)["']`))?.[1];
        if (!file) throw new Error(`[size-budget] core defines no element with define${name}() any more: say which one replaces it in CHAT_ELEMENTS.`);
        return `import { define${name} } from './packages/core/dist/${file}'; define${name}();`;
    })].join('\n');
}

/**
 * The scenarios: what an app writes, and the one name each keeps. `chat` is an app that imports
 * core's root; `chat-elements`, the same app when that root defines the chat's elements and no
 * other; `session`, one that holds a chat with no page under it.
 */
const SCENARIOS = {
    chat: CHAT,
    'chat-elements': CHAT,
    session: `import { AparteLogicConfig, createChatSession } from '@aparte/core/logic';
createChatSession({ config: new AparteLogicConfig() }).send('hi');`,
    logic: `import * as logic from '@aparte/core/logic';
console.log(logic);`,
    helper: `import { escapeHtml } from '@aparte/core/headless';
console.log(escapeHtml('<b>'));`,
};

/** The chat without aparté's look: the root sets no kit, and the browser's elements are drawn. */
const WITHOUT_OUR_KIT = {
    name: 'without-our-kit',
    setup(build) {
        build.onLoad({ filter: /[\\/]roles[\\/]aparte-kit\.js$/ }, () => ({ contents: 'export const aparteKit = null;', loader: 'js' }));
    },
};
/** The chat without the list of conversations, which most widgets do not show. */
const WITHOUT_THE_LIST = {
    name: 'without-the-list',
    setup(build) {
        build.onLoad({ filter: /[\\/]conversation-list[\\/]aparte-conversation-list\.js$/ }, () => ({
            contents: 'export class AparteConversationList {} export function defineConversationList() {}', loader: 'js',
        }));
    },
};
const ONE_COMPONENT = `
import { defineKit } from '@aparte/core/kit';
aparteGlobalConfig.setKit(defineKit({ contract: 1, name: 'one', roles: { button: (box, props, slot) => {
    const el = box.appendChild(document.createElement('button'));
    const draw = (next) => { el.textContent = next.label; el.onclick = next.onAct; slot.ready(); };
    draw(props);
    return { update: draw, destroy: () => el.remove() };
} } }));`;

/** Core's files for the roles that a chat loads, the heaviest first. */
const roleFiles = (modules) => modules
    .filter(({ file }) => /core\/dist\/(roles|kit)\b/.test(file))
    .map(({ file, bytes }) => `${file.replace(/^.*core\/dist\//, '')} ${bytes}`);

/** What the roles add to a chat, and which of their files it loads. */
export async function rolesWeight() {
    const [alone, whole, mounted] = await Promise.all([
        scenarioWeight(SCENARIOS.chat, { plugins: [WITHOUT_OUR_KIT, WITHOUT_THE_LIST] }),
        scenarioWeight(SCENARIOS.chat, { plugins: [WITHOUT_OUR_KIT] }),
        scenarioWeight(SCENARIOS.chat + ONE_COMPONENT, { plugins: [WITHOUT_OUR_KIT, WITHOUT_THE_LIST] }),
    ]);
    return {
        alone: { bytes: alone.first, files: roleFiles(alone.modules) },
        whole: { bytes: whole.first, files: roleFiles(whole.modules) },
        mounted: { bytes: mounted.first, files: roleFiles(mounted.modules) },
    };
}

/**
 * What an app made of `source` downloads, in gzip bytes: `first`, before anything is drawn (the
 * entry and every chunk it imports statically), and `later`, what an `import()` brings. `modules` are
 * the files of the first, with what each keeps once minified. `core` replaces core's root, and
 * `plugins` go to esbuild.
 */
export async function scenarioWeight(source, { core, plugins } = {}) {
    const result = await bundlePublished(source, {
        core, plugins, minify: true, platform: 'browser', splitting: true, define: { 'process.env.NODE_ENV': '"production"' },
    });
    const { outputs } = result.metafile;
    const reached = (kinds) => {
        const found = new Set();
        const queue = [Object.keys(outputs).find((key) => outputs[key].entryPoint === '<stdin>')];
        while (queue.length) {
            const key = queue.pop();
            if (found.has(key)) continue;
            found.add(key);
            for (const link of outputs[key].imports) if (kinds.includes(link.kind) && !link.external) queue.push(link.path);
        }
        return found;
    };
    const first = reached(['import-statement']);
    // esbuild writes a file for every `import()` it read, the ones it then dropped included.
    const asked = reached(['import-statement', 'dynamic-import']);
    const kept = new Map();
    for (const key of first) {
        for (const [file, { bytesInOutput }] of Object.entries(outputs[key].inputs)) kept.set(file, (kept.get(file) ?? 0) + bytesInOutput);
    }
    const written = result.outputFiles
        .map((file) => ({ key: Object.keys(outputs).find((key) => resolve(root, key) === file.path), contents: file.contents }))
        .filter((file) => /\.js$/.test(file.key));
    return {
        first: together(written.filter((file) => first.has(file.key)).map((file) => file.contents)),
        later: together(written.filter((file) => asked.has(file.key) && !first.has(file.key)).map((file) => file.contents)),
        modules: [...kept].map(([file, bytes]) => ({ file, bytes })).filter(({ bytes }) => bytes > 0).sort((a, b) => b.bytes - a.bytes),
    };
}

const kb = (bytes) => `${(bytes / KB).toFixed(1)} KB`;

/** What a scenario weighs over its two ceilings, in words; nothing when it holds both. */
export function overCeiling(name, weight, ceiling) {
    if (typeof ceiling?.first !== 'number' || typeof ceiling.later !== 'number') {
        return [`the scenario \`${name}\` has no ceiling in scenario-budget.json: it takes \`first\` and \`later\` (measured: ${weight.first} and ${weight.later} bytes).`];
    }
    return [['first', 'loads to draw'], ['later', 'loads later']]
        .filter(([part]) => weight[part] > ceiling[part])
        .map(([part, words]) => `the scenario \`${name}\` ${words} ${kb(weight[part])} gzip (${weight[part]} bytes), over its ${kb(ceiling[part])} ceiling (+${weight[part] - ceiling[part]} bytes).`);
}

const measure = (name) => scenarioWeight(SCENARIOS[name], name === 'chat-elements' ? { core: chatElementsRoot() } : {});

/** `--explain chat`: the files its first load is made of, and what each keeps once minified. */
async function explain(name) {
    if (!SCENARIOS[name]) {
        console.error(`[size-budget] --explain takes a scenario: ${Object.keys(SCENARIOS).join(', ')}.`);
        process.exit(1);
    }
    const { first, later, modules } = await measure(name);
    console.log(`[size-budget] ${name}: ${kb(first)} gzip to draw (${first} bytes), ${kb(later)} later (${later} bytes). Its first load, in minified bytes:`);
    for (const { file, bytes } of modules) console.log(`${String(bytes).padStart(8)}  ${file}`);
}

async function main() {
    const asked = process.argv.indexOf('--explain');
    if (asked !== -1) return explain(process.argv[asked + 1]);

    const packages = publishable(root).sort((a, b) => a.name.localeCompare(b.name));
    if (packages.length === 0) {
        console.error('[size-budget] no publishable package found under packages/: the walk went blind.');
        process.exit(1);
    }

    const measured = {};
    const unbuilt = [];
    for (const pkg of packages) {
        const dist = join(root, pkg.dir, 'dist');
        if (existsSync(dist)) measured[pkg.name] = packageWeight(dist);
        else unbuilt.push(pkg.name);
    }
    if (unbuilt.length) {
        console.error(`[size-budget] ${unbuilt.length} package(s) have no dist — build first: ${unbuilt.join(', ')}`);
        process.exit(1);
    }

    if (process.argv.includes('--write')) {
        const ceil = (bytes) => Math.ceil((bytes * (1 + HEADROOM)) / 256) * 256;
        const budget = Object.fromEntries(Object.entries(measured).map(([name, size]) => [name, { js: ceil(size.js), css: ceil(size.css) }]));
        writeFileSync(BUDGET, `${JSON.stringify(budget, null, 4)}\n`);
        console.log(`[size-budget] wrote ${Object.keys(budget).length} ceilings (measured + ${HEADROOM * 100}%) to apps/docs/src/data/size-budget.json.`);
        process.exit(0);
    }

    const budget = JSON.parse(readFileSync(BUDGET, 'utf8'));
    const problems = [];
    for (const [name, size] of Object.entries(measured)) {
        const ceiling = budget[name];
        if (!ceiling) {
            problems.push(`${name} has no ceiling: add it with --write and say why in the PR.`);
            continue;
        }
        for (const kind of ['js', 'css']) {
            if (size[kind] > ceiling[kind]) {
                problems.push(`${name} ${kind.toUpperCase()} is ${kb(size[kind])} gzip, over its ${kb(ceiling[kind])} ceiling (+${kb(size[kind] - ceiling[kind])}).`);
            }
        }
    }
    for (const name of Object.keys(budget)) {
        if (!measured[name]) problems.push(`${name} has a ceiling but is not a published package any more: remove it.`);
    }

    const scenarioBudget = JSON.parse(readFileSync(SCENARIO_BUDGET, 'utf8'));
    const scenarios = {};
    for (const [name, weight] of await Promise.all(Object.keys(SCENARIOS).map(async (name) => [name, await measure(name)]))) {
        scenarios[name] = weight;
        problems.push(...overCeiling(name, weight, scenarioBudget[name]));
    }
    for (const name of Object.keys(scenarioBudget)) {
        if (!scenarios[name]) problems.push(`scenario-budget.json holds \`${name}\`, which nothing measures any more: remove it.`);
    }

    const kit = JSON.parse(readFileSync(KIT_BUDGET, 'utf8'));
    const roles = await rolesWeight();
    const cost = {
        alone: roles.alone.bytes - kit.before.alone,
        whole: roles.whole.bytes - kit.before.whole,
        mounted: roles.mounted.bytes - roles.alone.bytes,
    };
    for (const [name, what] of Object.entries({
        alone: 'the roles cost a chat without a kit nor a list of conversations',
        whole: 'the roles cost a chat without a kit, its list included',
        mounted: 'a kit that mounts one component costs',
    })) {
        if (cost[name] > kit.ceiling[name]) problems.push(`${what} ${cost[name]} bytes gzip, over the ${kit.ceiling[name]} of kit-budget.json. Its files, in bytes: ${roles[name].files.join(', ')}.`);
    }

    if (problems.length) {
        console.error(`[size-budget] ${problems.length} problem(s):\n  - ${problems.join('\n  - ')}`);
        console.error('  A ceiling rises on purpose: `node scripts/check-size-budget.mjs --write`, and the PR says why the package grew.');
        console.error('  A scenario\'s ceiling is edited by hand, in a commit of its own; `--explain <scenario>` says what its first load is made of.');
        process.exit(1);
    }
    const core = measured['@aparte/core'];
    const total = Object.values(measured).reduce((sum, size) => sum + size.js + size.css, 0);
    console.log(`[size-budget] OK: ${Object.keys(measured).length} packages within their ceilings; @aparte/core ${kb(core.js)} JS + ${kb(core.css)} CSS gzip, all packages ${kb(total)}.`);
    console.log(`[size-budget] to draw: ${Object.entries(scenarios).map(([name, { first, later }]) => `${name} ${kb(first)}${later ? ` (then ${kb(later)})` : ''}`).join(', ')}.`);
    console.log(`[size-budget] the roles: ${kb(cost.alone)} in a chat without a kit, ${kb(cost.whole)} with the list of conversations, ${kb(cost.mounted)} more for a kit that mounts components.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
