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
 * by esbuild from the published files. `apps/docs/src/data/scenario-budget.json` holds each ceiling,
 * in bytes, for what loads before anything is drawn.
 *
 * Raising a ceiling is a decision, made in the pull request that needs it and visible in its
 * diff: rewrite the file with `--write`, which sets every ceiling to the measured size plus the
 * headroom below, and say in the PR why the package grew. A scenario's ceiling is written by hand,
 * in a commit of its own: it is the promise made to an app, and it does not follow the code up.
 *
 * Why it exists: the startup weight of a working chat went from 88 KB to 122 KB gzip between
 * 0.19.2 and 0.32.1, one feature at a time, and nothing said so until the comparison page was
 * re-measured by hand. The site's chart measures a whole chat against other libraries, by hand;
 * this measures every package on every gate run.
 *
 * Usage (part of `pnpm gate`, after the build — it reads `dist`):
 *   node scripts/check-size-budget.mjs            check
 *   node scripts/check-size-budget.mjs --write    set the ceilings from the current build
 */
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { gzipSync } from 'node:zlib';
import { publishable } from './publishable.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const BUDGET = join(root, 'apps/docs/src/data/size-budget.json');
const SCENARIO_BUDGET = join(root, 'apps/docs/src/data/scenario-budget.json');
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

/**
 * The scenarios: what an app writes, and the one name each keeps. `chat` is an app that imports
 * core's root and streams a model's reply as Markdown, the way the home page's chart measures it.
 */
const SCENARIOS = {
    chat: `import { aparteGlobalConfig, AparteClient, AparteDirectTransport } from '@aparte/core';
import { createOpenAICompatProvider, presets } from '@aparte/provider-openai-compat';
import { setupMarkedProvider } from '@aparte/plugin-marked';
import { setupStreamingMarkdownProvider } from '@aparte/plugin-streaming-markdown';
setupMarkedProvider();
setupStreamingMarkdownProvider();
aparteGlobalConfig.registerAIProvider(createOpenAICompatProvider(presets.OPENAI));
aparteGlobalConfig.setTransport(new AparteDirectTransport({ byok: true }));
new AparteClient().start();
document.body.innerHTML = '<aparte-chat></aparte-chat>';`,
    helper: `import { escapeHtml } from '@aparte/core/headless';
console.log(escapeHtml('<b>'));`,
};

/** Resolve `@aparte/*` from the app's lines through each package's own published exports map. */
const published = {
    name: 'published-packages',
    setup(build) {
        const dirs = new Map(publishable(root).map((pkg) => [pkg.name, join(root, pkg.dir)]));
        build.onResolve({ filter: /^@aparte\// }, (args) => {
            const dir = dirs.get(args.path.split('/').slice(0, 2).join('/'));
            // A package may import itself by name, so its own directory answers for its map.
            if (args.pluginData?.published || args.importer !== '<stdin>' || !dir) return undefined;
            return build.resolve(args.path, { kind: args.kind, resolveDir: dir, pluginData: { published: true } });
        });
    },
};

/**
 * What an app made of `source` downloads, in gzip bytes: `first`, before anything is drawn (the
 * entry and every chunk it imports statically), and `later`, what an `import()` brings.
 */
export async function scenarioWeight(source) {
    // Core's own copy: the repo root declares none, and nothing else here needs one.
    const esbuild = createRequire(join(root, 'packages/core/package.json'))('esbuild');
    const result = await esbuild.build({
        stdin: { contents: source, resolveDir: root, loader: 'js' },
        bundle: true, minify: true, format: 'esm', platform: 'browser', target: 'es2022',
        splitting: true, outdir: 'out', write: false, metafile: true, absWorkingDir: root,
        // The repo's tsconfig maps the packages to their source; an app has no such map.
        tsconfigRaw: '{}',
        plugins: [published],
        loader: { '.css': 'empty' }, define: { 'process.env.NODE_ENV': '"production"' }, logLevel: 'silent',
    });
    const { outputs } = result.metafile;
    const first = new Set();
    const queue = [Object.keys(outputs).find((key) => outputs[key].entryPoint === '<stdin>')];
    while (queue.length) {
        const key = queue.pop();
        if (first.has(key)) continue;
        first.add(key);
        for (const link of outputs[key].imports) if (link.kind === 'import-statement' && !link.external) queue.push(link.path);
    }
    const written = result.outputFiles
        .map((file) => ({ key: Object.keys(outputs).find((key) => resolve(root, key) === file.path), contents: file.contents }))
        .filter((file) => /\.js$/.test(file.key));
    return {
        first: together(written.filter((file) => first.has(file.key)).map((file) => file.contents)),
        later: together(written.filter((file) => !first.has(file.key)).map((file) => file.contents)),
    };
}

const kb = (bytes) => `${(bytes / KB).toFixed(1)} KB`;

async function main() {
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
    await Promise.all(Object.entries(SCENARIOS).map(async ([name, source]) => { scenarios[name] = await scenarioWeight(source); }));
    for (const [name, { first }] of Object.entries(scenarios)) {
        const ceiling = scenarioBudget[name];
        if (!ceiling) problems.push(`the scenario \`${name}\` has no ceiling in scenario-budget.json (measured: ${first} bytes).`);
        else if (first > ceiling) problems.push(`the scenario \`${name}\` is ${kb(first)} gzip (${first} bytes), over its ${kb(ceiling)} ceiling (+${first - ceiling} bytes).`);
    }
    for (const name of Object.keys(scenarioBudget)) {
        if (!scenarios[name]) problems.push(`scenario-budget.json holds \`${name}\`, which nothing measures any more: remove it.`);
    }

    if (problems.length) {
        console.error(`[size-budget] ${problems.length} problem(s):\n  - ${problems.join('\n  - ')}`);
        console.error('  A ceiling rises on purpose: `node scripts/check-size-budget.mjs --write`, and the PR says why the package grew.');
        console.error('  A scenario\'s ceiling is edited by hand, in a commit of its own.');
        process.exit(1);
    }
    const core = measured['@aparte/core'];
    const total = Object.values(measured).reduce((sum, size) => sum + size.js + size.css, 0);
    console.log(`[size-budget] OK: ${Object.keys(measured).length} packages within their ceilings; @aparte/core ${kb(core.js)} JS + ${kb(core.css)} CSS gzip, all packages ${kb(total)}.`);
    console.log(`[size-budget] to draw: ${Object.entries(scenarios).map(([name, { first, later }]) => `${name} ${kb(first)}${later ? ` (then ${kb(later)})` : ''}`).join(', ')}.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
