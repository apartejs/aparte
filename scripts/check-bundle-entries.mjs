/**
 * A separate entry point exists to keep weight OUT. Prove that it does.
 *
 * Ratified decision #9(b): runtime laziness is not distribution weight. A static
 * import of shiki's full grammar bundle costs every consumer 302 chunks whatever
 * the options say, which is why `@aparte/plugin-shiki/core` exists — the lever is a
 * separate entry, not a flag.
 *
 * That promise was carried by a COMMENT ("verified by `dist/core.js` importing
 * nothing but `@aparte/core`"), and nothing verified it. One added import in
 * `core.ts` would silently restore the whole regression with every test green,
 * because no test and no bundle-size check exists anywhere in the repo.
 *
 * The rule is one line per entry: which bare specifiers is it allowed to pull?
 *
 * Run by `pnpm gate`.
 */
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { publishable } from './publishable.mjs';

/**
 * Every bare specifier reachable from `entry`, following relative imports into the
 * chunks they point at.
 *
 * A bundler splits one entry across several files, so "what does this entry pull"
 * cannot be answered by reading the entry alone. Cycles and repeats are guarded by
 * `seen`; a relative import that does not resolve to a file on disk is reported,
 * because a chunk this guard cannot open is a chunk it cannot vouch for.
 */
function bareSpecifiersTransitively(entry) {
    return walkEntry(entry).bare;
}

/** The walk itself: the bare specifiers found, and every file it opened on the way. */
function walkEntry(entry) {
    const seen = new Set();
    const bare = new Set();
    const queue = [entry];
    while (queue.length) {
        const file = queue.shift();
        if (seen.has(file)) continue;
        seen.add(file);
        for (const spec of specifiers(file)) {
            if (!spec.startsWith('.')) { bare.add(spec); continue; }
            const next = resolve(dirname(file), spec);
            if (existsSync(next)) queue.push(next);
            else bare.add(`${spec} (unresolved from ${file})`);
        }
    }
    return { bare: [...bare], files: seen };
}

/** entry file → the bare specifiers it may import, and why that matters. */
const CONTRACTS = [
    {
        file: 'packages/core/dist/index.js',
        bareOnly: true,
        allowed: ['@aparte/engine'],
        never: /\/core\/dist\/(kit|roles\/mounted)\.js/,
        why: 'the zero-THIRD-PARTY-dependency promise: @aparte/engine is the one dependency, first-party '
            + '(audit 2026-08-28, D1 — the agent loop is engine\'s and ships once); the README, the docs '
            + 'and the badge all say core pulls nothing else, '
            + 'and nine `check:*` scripts existed without one of them asserting it. `package.json` '
            + 'having no `dependencies` is not the same claim — a bundled import would satisfy that '
            + 'and break the promise. This reads the built bytes: not one bare specifier. And what mounts '
            + 'a kit\'s components travels with the kit, by `@aparte/core/kit`: a chat drawn with classes '
            + 'must not carry it',
    },
    {
        file: 'packages/core/dist/index.node.js',
        bareOnly: true,
        allowed: ['@aparte/engine'],
        never: /\/core\/dist\/roles\/(mounted|aparte-kit)\.js/,
        why: 'the SSR entry makes the same promise and is built separately, so it can drift alone. '
            + 'It is a 1.8 KB re-export shim, so this only means anything now that the check follows '
            + 'the chunks it points at',
    },
    {
        file: 'packages/core/dist/all.js',
        bareOnly: true,
        allowed: ['@aparte/engine'],
        never: /\/core\/dist\/(kit|roles\/mounted)\.js/,
        why: 'the root, and every element that goes around a chat: it keeps the root\'s promises',
    },
    {
        file: 'packages/core/dist/elements.js',
        bareOnly: true,
        allowed: ['@aparte/engine'],
        never: /\/core\/dist\/(index(\.node)?\.js|all\.js|define-root\.js|kit\.js|roles\/(mounted|aparte-kit)\.js|primitives\/(select|progress-spinner)\/)/,
        why: 'the elements by name: the root, which defines them all, would come back with the one an app takes',
    },
    {
        file: 'packages/core/dist/elements.node.js',
        bareOnly: true,
        allowed: [],
        never: /\/core\/dist\/(?!elements\.node\.js)/,
        why: 'the same names where there is no page: functions that do nothing, and not one file more',
    },
    {
        file: 'packages/core/dist/logic.js',
        bareOnly: true,
        allowed: ['@aparte/engine'],
        never: /\/core\/dist\/(config\/aparte-config\.js|renderers\/|components\/|primitives\/|elements\.js|index(\.node)?\.js)/,
        why: 'the logic without a page: what draws would come back through one import of the page\'s '
            + 'config, and a mobile app or a worker would load it all to hold a conversation',
    },
    {
        file: 'packages/core/dist/drawing.js',
        bareOnly: true,
        allowed: [],
        never: /\/core\/dist\/(?!drawing\.js)/,
        why: 'one function a renderer of charts hears the look by: another file of core would come with every chart',
    },
    {
        file: 'packages/core/dist/kit.js',
        bareOnly: true,
        allowed: [],
        never: /\/core\/dist\/(components\/|primitives\/|renderers\/|client\/|elements\.js|index(\.node)?\.js|roles\/(engine|aparte-kit)\.js)/,
        why: 'what a kit of components brings with it, and that alone: an element of core here would ship '
            + 'with every kit, beside the copy the page already has',
    },
    // React's components and Angular's directives each define their element, by a name of `/elements`;
    // Vue and Svelte write the tag by hand.
    ...[
        ['react/dist/index.js', ['@aparte/core', '@aparte/core/elements', 'react', 'react-dom', 'react/jsx-runtime'], /\/react\/dist\/kit\.js/],
        ['vue/dist/index.js', ['@aparte/core', 'vue'], /\/vue\/dist\/kit\.js/],
        ['svelte/dist/index.js', ['@aparte/core', 'svelte'], /\/svelte\/dist\/kit\//],
        ['angular/dist/fesm2022/aparte-angular.mjs', ['@aparte/core', '@aparte/core/elements', '@angular/core', '@angular/common', 'rxjs', 'tslib'], /aparte-angular-kit\.mjs/],
    ].map(([file, allowed, never]) => ({
        file: `packages/wrappers/${file}`,
        bareOnly: true,
        allowed,
        never,
        why: 'the chat of a framework lends its place in the tree to a kit, and that is all it carries: '
            + 'what draws a kit\'s components is the entry `/kit`, for the apps that have one',
    })),
    ...[
        ['react/dist/kit.js', ['react', 'react-dom', 'react-dom/client', 'react/jsx-runtime']],
        ['vue/dist/kit.js', ['vue']],
        ['svelte/dist/kit/index.js', ['svelte']],
        ['angular/dist/fesm2022/aparte-angular-kit.mjs', ['@angular/core', '@angular/platform-browser', 'tslib']],
    ].map(([file, allowed]) => ({
        file: `packages/wrappers/${file}`,
        bareOnly: true,
        allowed: ['@aparte/core/kit', ...allowed],
        never: /\/(dist\/index|aparte-angular)\.m?js$/,
        why: 'a kit brings what mounts its components, on the framework the app already has: a copy of it '
            + 'in here would be a second one on the page',
    })),
    {
        file: 'packages/plugins/kit/dist/index.js',
        bareOnly: true,
        allowed: ['@aparte/core/headless', '@aparte/core/kit'],
        why: 'our look is a kit like another: through the entry without elements it brings none back, to an app '
            + 'that defines the ones it shows',
    },
    {
        file: 'packages/plugins/shiki/dist/core.js',
        // What makes a theme out of the chat's variables, from the module the caller builds its highlighter with.
        allowed: ['@aparte/core', 'shiki/core'],
        why: 'the size-conscious entry: the caller builds the highlighter, so no grammar, no theme and no engine must be pulled in',
    },
    {
        file: 'packages/plugins/shiki/dist/index.js',
        allowed: ['@aparte/core', 'shiki/core', 'shiki/engine/javascript', 'shiki/langs', 'shiki/themes', './core.js'],
        why: 'the batteries-included entry: pulling shiki is the point, on its JavaScript engine — '
            + '`shiki` itself (or `shiki/wasm`) would bring the WebAssembly chunk back',
    },
    {
        file: 'packages/plugins/marked/dist/index.js',
        allowed: ['@aparte/core', 'marked', './math.js'],
        why: 'the one-shot entry: remend belongs to `./streaming`, and a consumer who renders only '
            + 'finished replies must not have it in their graph',
    },
    {
        file: 'packages/plugins/marked/dist/streaming.js',
        allowed: ['@aparte/core', 'marked', 'remend', './math.js'],
        why: 'the streaming entry: completing unclosed Markdown with remend is the point',
    },
    {
        file: 'packages/plugins/marked/dist/math.js',
        allowed: [],
        why: 'the maths tokenizer both entries share: it imports nothing, not even marked, whose '
            + 'types alone it uses',
    },
    {
        file: 'packages/plugins/katex/dist/core.js',
        allowed: ['@aparte/core'],
        why: 'the entry that takes the KaTeX you hand it: katex itself must not be pulled in',
    },
    {
        file: 'packages/plugins/katex/dist/index.js',
        allowed: ['@aparte/core', 'katex', './core.js'],
        why: 'the batteries-included entry: loading katex on the first formula is the point',
    },
    {
        file: 'packages/plugins/mermaid/dist/core.js',
        // The second: what tells a drawing that the look changed.
        allowed: ['@aparte/core', '@aparte/core/drawing'],
        why: 'the entry that takes the Mermaid you hand it: mermaid itself must not be pulled in',
    },
    {
        file: 'packages/plugins/mermaid/dist/index.js',
        allowed: ['@aparte/core', 'mermaid', './core.js'],
        why: 'the batteries-included entry: loading mermaid on the first diagram is the point',
    },
    {
        file: 'packages/plugins/cards/dist/index.js',
        allowed: ['@aparte/core'],
        bareOnly: true,
        isolated: true,
        why: 'the kit: core alone, so a card of your own costs nothing else',
    },
    {
        file: 'packages/plugins/cards/dist/weather.js',
        allowed: ['@aparte/core', '@aparte/core/icons'],
        bareOnly: true,
        isolated: true,
        why: 'one card, its kit chunks and core: no card pulls another card (isolated), and no third party (FIRST_PARTY_ONLY below)',
    },
    {
        file: 'packages/plugins/cards/dist/items.js',
        allowed: ['@aparte/core', '@aparte/core/icons'],
        bareOnly: true,
        isolated: true,
        why: 'one card, its kit chunks and core: no card pulls another card or a third party',
    },
    {
        file: 'packages/plugins/cards/dist/product.js',
        allowed: ['@aparte/core', '@aparte/core/icons'],
        bareOnly: true,
        isolated: true,
        why: 'one card, its kit chunks and core: no card pulls another card or a third party',
    },
    {
        file: 'packages/plugins/cards/dist/place.js',
        allowed: ['@aparte/core', '@aparte/core/icons'],
        bareOnly: true,
        isolated: true,
        why: 'one card, its kit chunks and core: no card pulls another card or a third party',
    },
    {
        file: 'packages/plugins/cards/dist/stats.js',
        allowed: ['@aparte/core', '@aparte/core/icons'],
        bareOnly: true,
        isolated: true,
        why: 'one card, its kit chunks and core: no card pulls another card or a third party',
    },
    {
        file: 'packages/plugins/cards/dist/order.js',
        allowed: ['@aparte/core', '@aparte/core/icons'],
        bareOnly: true,
        isolated: true,
        why: 'one card, its kit chunks and core: no card pulls another card or a third party',
    },
    {
        file: 'packages/plugins/cards/dist/stock.js',
        allowed: ['@aparte/core', '@aparte/core/icons'],
        bareOnly: true,
        isolated: true,
        why: 'one card, its kit chunks and core: no card pulls another card or a third party',
    },
    {
        file: 'packages/plugins/cards/dist/plan.js',
        allowed: ['@aparte/core', '@aparte/core/icons'],
        bareOnly: true,
        isolated: true,
        why: 'one card, its kit chunks and core: no card pulls another card or a third party',
    },
    {
        file: 'packages/plugins/cards/dist/score.js',
        allowed: ['@aparte/core', '@aparte/core/icons'],
        bareOnly: true,
        isolated: true,
        why: 'one card, its kit chunks and core: no card pulls another card or a third party',
    },
    {
        file: 'packages/plugins/cards/dist/media.js',
        // The last: Escape closes the pictures in full, and not an app's dialog around the chat (`answersEscape`).
        allowed: ['@aparte/core', '@aparte/core/icons', '@aparte/core/kit'],
        bareOnly: true,
        isolated: true,
        why: 'one card, its kit chunks and core: no card pulls another card or a third party',
    },
    {
        file: 'packages/plugins/cards/dist/link.js',
        allowed: ['@aparte/core', '@aparte/core/icons'],
        bareOnly: true,
        isolated: true,
        why: 'one card, its kit chunks and core: no card pulls another card or a third party',
    },
    {
        file: 'packages/plugins/echarts/dist/core.js',
        // The second: what tells a drawing that the look changed.
        allowed: ['@aparte/core', '@aparte/core/drawing'],
        why: 'the entry that takes the ECharts you hand it: echarts itself must not be pulled in',
    },
    {
        file: 'packages/plugins/echarts/dist/index.js',
        allowed: ['@aparte/core', 'echarts', './core.js'],
        why: 'the batteries-included entry: loading echarts on the first chart is the point',
    },
    {
        file: 'packages/plugins/chartjs/dist/core.js',
        // The second: what tells a drawing that the look changed.
        allowed: ['@aparte/core', '@aparte/core/drawing'],
        why: 'the entry that takes the Chart.js you hand it: chart.js itself must not be pulled in',
    },
    {
        file: 'packages/plugins/chartjs/dist/index.js',
        // The second: the colours of the series, which this entry hands on.
        allowed: ['@aparte/core', '@aparte/core/drawing', 'chart.js/auto', './core.js'],
        why: 'the batteries-included entry: loading chart.js/auto on the first chart is the point',
    },
    {
        file: 'packages/providers/ai/transformers/dist/worker.js',
        bareOnly: true,
        allowed: ['@huggingface/transformers'],
        why: 'the worker is COPIED, not imported: a consumer\'s bundler processes it as a module '
            + 'reached from `new Worker(new URL(\'./worker.js\', import.meta.url))`, and whatever it cannot '
            + 'resolve inside there fails at model-load time in the browser, not at build time. It used '
            + 'to be emitted by Vite\'s worker plugin as a hashed chunk beside two more hashed runner '
            + 'chunks, so this contract could not even name the file. `@huggingface/transformers` is the '
            + 'one bare specifier allowed, because it is the peer the consumer installed; the runners are '
            + 'relative on purpose, so they follow the worker to whatever origin serves it',
    },
];

/** Bare + relative specifiers a built ESM file imports or re-exports. */
function specifiers(file) {
    const src = readFileSync(file, 'utf8');
    const found = new Set();
    for (const m of src.matchAll(/(?:^|[\s;}])(?:import|export)[^;]*?from\s*["']([^"']+)["']/g)) found.add(m[1]);
    for (const m of src.matchAll(/(?:^|[\s;}])import\s*["']([^"']+)["']/g)) found.add(m[1]);
    for (const m of src.matchAll(/\bimport\(\s*["']([^"']+)["']\s*\)/g)) found.add(m[1]);
    return [...found];
}

const problems = [];
for (const { file, allowed, why, bareOnly, isolated, never } of CONTRACTS) {
    if (!existsSync(file)) {
        problems.push(`${file} is missing — run \`pnpm build\` first.`);
        continue;
    }
    // `bareOnly` contracts do not FORBID relative specifiers — they FOLLOW them.
    //
    // Vite emits a content-hashed shared chunk no contract can name, and skipping
    // it made this guard read a 166 KB re-export shim while 269 KB of core sat in
    // the unopened chunk. Since Vite puts a new dependency's import into whichever
    // output the importing module lands in, and most of core lands in the chunk, a
    // build that imported `marked` and `dompurify` passed cleanly. The SSR entry
    // was worse: 1.8 KB of shim, and the comment below it called that "built
    // separately, so it can drift alone".
    //
    // An internal chunk is still not a dependency, so relative specifiers are not
    // reported — they are walked, and the bare specifiers found inside them are.
    // Contracts that name a relative entry on purpose (shiki's `./core.js`) leave
    // the flag off, so their listing stays exact.
    const extra = (bareOnly ? bareSpecifiersTransitively(file) : specifiers(file))
        .filter(s => !allowed.includes(s));
    // `isolated`: an entry that must not pull in another entry of its package — one card
    // imported is one card shipped. Shared chunks (the kit) are fine; a sibling entry is not.
    if (isolated) {
        const opened = walkEntry(file).files;
        const siblings = CONTRACTS.filter((c) => c.isolated && c.file !== file && dirname(c.file) === dirname(file));
        for (const sibling of siblings) {
            if (opened.has(resolve(sibling.file))) problems.push(`${file} reaches ${sibling.file}: importing one entry would ship the other too.\n    why    : ${why}`);
        }
    }
    // `never`: files of its own package the entry must not reach, however far down.
    const reached = never ? [...walkEntry(file).files].map((path) => path.replace(/\\/g, '/')).filter((path) => never.test(path)) : [];
    if (reached.length) problems.push(`${file} reaches ${reached.map((path) => path.split('/dist/').pop()).join(', ')}.\n    why    : ${why}`);
    if (extra.length) {
        problems.push(
            `${file} imports ${extra.map(s => `\`${s}\``).join(', ')}, which is not in its contract.\n`
            + `    allowed: ${allowed.join(', ')}\n`
            + `    why    : ${why}`,
        );
    }
}

/**
 * What a kit costs the chat of a framework that has none: the place it lends, 256 bytes at most.
 * Weighed on the entry's own files, minified, one block; `kit-budget.json` holds what each weighed
 * before. A pull request about something else moves its number by its own delta, up or down.
 */
const { before, ceiling } = JSON.parse(readFileSync('apps/docs/src/data/kit-budget.json', 'utf8'));
const { transformSync } = createRequire(resolve('packages/core/package.json'))('esbuild');
const minified = (file) => {
    const src = readFileSync(file, 'utf8');
    // A Svelte file is compiled by the app: its comments go there, and what is left is what counts.
    if (file.endsWith('.svelte')) return src.replace(/<!--[\s\S]*?-->|\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, '').replace(/\s+/g, ' ');
    return transformSync(src, { minify: true, format: 'esm' }).code;
};
for (const [entry, weighed] of Object.entries(before.wrappers)) {
    const file = `packages/wrappers/${entry}`;
    if (!existsSync(file)) { problems.push(`${file} is missing — run \`pnpm build\` first.`); continue; }
    const now = gzipSync([...walkEntry(file).files].map(minified).join(''), { level: 9 }).length;
    if (now - weighed > ceiling.wrapper) problems.push(`${file} takes ${now - weighed} bytes more than before the kits (${now} for ${weighed}), over the ${ceiling.wrapper} of kit-budget.json: what a kit needs belongs in \`/kit\`.`);
}

/**
 * The other half of the zero-dependency promise: nothing DECLARED either.
 *
 * The specifier scan above can only catch a dependency the bundler leaves external,
 * and `packages/core/vite.config.ts` declares no `external`, so Rollup INLINES a
 * third-party import and the scan sees nothing at all. The realistic way this
 * promise breaks is a line added to `dependencies` — the README, the docs and the
 * badge all say there are none, and until now nothing asserted it.
 *
 * `devDependencies` are none of this check's business: they do not ship.
 *
 * One exception, by decision (audit 2026-08-28, D1): `@aparte/engine` in `dependencies`.
 * The agent loop is engine's and core drives it, so core installs engine — first-party,
 * versioned with it, zero third-party code. Anything else stays forbidden.
 */
/**
 * Packages that may depend on aparté's own packages and nothing else. The cards' bundle
 * externalises only `@aparte/core`, so a third-party import would be inlined and the scan
 * above would never see it as a bare specifier: the manifest is where it would show.
 */
const FIRST_PARTY_ONLY = ['packages/plugins/cards/package.json'];
for (const manifest of FIRST_PARTY_ONLY) {
    const pkg = JSON.parse(readFileSync(manifest, 'utf8'));
    for (const field of ['dependencies', 'peerDependencies', 'optionalDependencies']) {
        const names = Object.keys(pkg[field] ?? {}).filter((n) => !n.startsWith('@aparte/'));
        if (names.length) problems.push(`${manifest} declares ${field}: ${names.join(', ')}.\n    why    : each card is drawn with the kit and core alone; a library it needs belongs in its own plugin.`);
    }
}

const ZERO_DEP_PACKAGES = ['packages/core/package.json'];
const FIRST_PARTY_ALLOWED = new Set(['@aparte/engine']);
for (const manifest of ZERO_DEP_PACKAGES) {
    const pkg = JSON.parse(readFileSync(manifest, 'utf8'));
    for (const field of ['dependencies', 'peerDependencies', 'optionalDependencies']) {
        const names = Object.keys(pkg[field] ?? {}).filter((n) => !(field === 'dependencies' && FIRST_PARTY_ALLOWED.has(n)));
        if (!names.length) continue;
        problems.push(
            `${manifest} declares ${field}: ${names.join(', ')}.\n`
            + '    why    : the zero-dependency promise. Core is the one package that must install\n'
            + '             nothing alongside itself — a markdown renderer, a highlighter or a\n'
            + '             sanitizer belongs in a providers/* or plugins/* the consumer opts into.',
        );
    }
}

/**
 * No published module of core imports itself back, however far round.
 *
 * Core ships one file per module, so its modules run in the order the CONSUMER's bundler leaves
 * them. webpack drops the imports of the root an app does not use, and enters what is left by
 * another file: with a cycle in the graph, a constant is then read before the module that declares
 * it has run. A list of renderers did exactly that — `import '@aparte/core'` alone built without a
 * word, threw on load and defined no element, in webpack's production mode only. With no cycle, a
 * module's dependencies have always run first, whichever file is entered.
 */
const CORE_DIST = 'packages/core/dist';
/** Below this many modules read, the walk went blind. */
const MODULE_FLOOR = 100;

function modulesIn(dir) {
    if (!existsSync(dir)) return [];
    return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
        const full = resolve(dir, entry.name);
        if (entry.isDirectory()) return modulesIn(full);
        return entry.name.endsWith('.js') ? [full] : [];
    });
}

/** The first cycle found from any of `files`, as the files it goes through, or null. */
function findCycle(files) {
    const done = new Set();
    const path = [];
    const visit = (file) => {
        const at = path.indexOf(file);
        if (at >= 0) return [...path.slice(at), file];
        if (done.has(file)) return null;
        path.push(file);
        for (const spec of specifiers(file)) {
            const next = spec.startsWith('.') ? resolve(dirname(file), spec) : null;
            const cycle = next && existsSync(next) ? visit(next) : null;
            if (cycle) return cycle;
        }
        path.pop();
        done.add(file);
        return null;
    };
    for (const file of files) {
        const cycle = visit(file);
        if (cycle) return cycle;
    }
    return null;
}

const coreModules = modulesIn(CORE_DIST);
if (coreModules.length < MODULE_FLOOR) problems.push(`only ${coreModules.length} module(s) read in ${CORE_DIST}, expected at least ${MODULE_FLOOR}.`);
const cycle = findCycle(coreModules);
if (cycle) {
    problems.push(
        `${CORE_DIST} has an import cycle: ${cycle.map((file) => file.replace(/\\/g, '/').split('/dist/').pop()).join(' -> ')}\n`
        + '    why    : a bundler that enters it by another file reads a constant before it exists, and the\n'
        + '             page loads with no element. Move what both sides need into a file of its own.',
    );
}

/**
 * No other package ships a copy of core.
 *
 * Rollup compares a string in `external` word for word, so `'@aparte/core'` leaves
 * `@aparte/core/icons` inlined: the package would carry its own error class and its own
 * registries beside the app's, with every test green. The sourcemaps say what each bundle
 * was made of, whichever subpath it came through.
 */
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
/** Its build writes no sourcemap: `svelte-package` ships the components as source. */
const WITHOUT_MAPS = new Set(['@aparte/svelte']);
/** Below this many packages read, the walk went blind. */
const COPY_FLOOR = 25;

const mapsIn = (dir) => !existsSync(dir) ? [] : readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) return mapsIn(full);
    return /\.m?js\.map$/.test(entry.name) ? [full] : [];
});

let mapped = 0;
for (const pkg of publishable(ROOT)) {
    if (pkg.name === '@aparte/core' || WITHOUT_MAPS.has(pkg.name)) continue;
    const maps = mapsIn(join(ROOT, pkg.dir, 'dist'));
    if (!maps.length) {
        problems.push(`${pkg.name} has no sourcemap to read — run \`pnpm build\` first.`);
        continue;
    }
    mapped++;
    const copied = new Set(maps.flatMap((map) => JSON.parse(readFileSync(map, 'utf8')).sources)
        .map((source) => source.replace(/\\/g, '/'))
        .filter((source) => /(^|\/)core\/(src|dist)\//.test(source)));
    if (copied.size) {
        problems.push(
            `${pkg.name} carries its own copy of core: ${[...copied].join(', ')}\n`
            + '    why    : an app would hold two of core\'s modules. Keep `/^@aparte\\/core(\\/|$)/` in the\n'
            + '             `external` of its vite.config.ts: a plain string does not match a subpath.',
        );
    }
}
if (mapped < COPY_FLOOR) problems.push(`only ${mapped} package(s) read for a copy of core, expected at least ${COPY_FLOOR}.`);

/**
 * The import map of the upgrade guide names every part of aparté that a published file asks for.
 *
 * A bundler finds `@aparte/core/icons` by itself. A page with an import map does not, and a line that
 * is missing stops its whole script: a page with one card had no chat at all.
 */
const GUIDE = 'apps/docs/src/content/docs/guides/upgrading.mdx';
const map = /<script type="importmap">\s*([\s\S]*?)<\/script>/.exec(readFileSync(GUIDE, 'utf8'))?.[1];
const mappedNames = map ? JSON.parse(map).imports : {};
const asked = new Map();
for (const { name, dir } of publishable(ROOT)) {
    if (name === '@aparte/react-native') continue; // no page, so no map
    for (const file of modulesIn(join(ROOT, dir, 'dist'))) {
        for (const spec of specifiers(file)) if (/^@aparte\/(core|engine|kit)(\/|$)/.test(spec)) asked.set(spec, name);
    }
}
for (const [spec, name] of asked) {
    if (!mappedNames[spec]) problems.push(`${name} imports \`${spec}\`, which the import map of ${GUIDE} does not name.\n    why    : a page that copies the map stops on the first name it cannot resolve.`);
}
for (const [spec, path] of Object.entries(mappedNames)) {
    const file = path.replace('/vendor/aparte-kit/', 'packages/plugins/kit/').replace(/^\/vendor\/aparte-/, 'packages/');
    if (!existsSync(join(ROOT, file))) problems.push(`the import map of ${GUIDE} sends \`${spec}\` to ${path}, and ${file} does not exist.`);
}
if (asked.size < 5) problems.push(`only ${asked.size} name(s) of aparté's read in what the packages ship, expected at least 5.`);

/**
 * A plain chat carries no session object.
 *
 * The public session (`createChatSession`) is made on demand: `client/session-of.ts` is the only file of
 * the page that imports it. One import more, from the client or an element, and every chat downloads it.
 */
const SESSION = 'session/create-chat-session.js';
const { build } = createRequire(join(ROOT, 'packages/core/package.json'))('esbuild');
const carried = async (source) => {
    const { metafile } = await build({
        stdin: { contents: source, resolveDir: ROOT, loader: 'js' }, bundle: true, write: false, metafile: true, format: 'esm', platform: 'browser',
        logLevel: 'error', loader: { '.css': 'empty' }, alias: { '@aparte/core': join(ROOT, CORE_DIST, 'index.js'), '@aparte/engine': join(ROOT, 'packages/engine/dist/index.js') },
    });
    const [{ inputs }] = Object.values(metafile.outputs);
    return Object.entries(inputs).some(([file, { bytesInOutput }]) => bytesInOutput > 0 && file.replace(/\\/g, '/').endsWith(SESSION));
};
const CHAT = "import { AparteClient } from '@aparte/core'; new AparteClient().start(); document.body.innerHTML = '<aparte-chat></aparte-chat>';";
if (await carried(CHAT)) problems.push(`an app with a chat and a client carries ${SESSION}: something of the page imports it beside client/session-of.ts.`);
if (!await carried(`${CHAT} import { sessionOf } from '@aparte/core'; console.log(sessionOf);`)) problems.push(`an app that calls sessionOf does not carry ${SESSION}: this check reads nothing any more.`);

if (problems.length) {
    console.error(`\n[bundle-entries] ${problems.length} problem(s):\n`);
    for (const p of problems) console.error(`  ${p}\n`);
    console.error(
        'Either move the import to the batteries-included entry, or change the contract\n'
        + 'in this script AND the claim in the docs — the two have to say the same thing.\n',
    );
    process.exit(1);
}

console.log(
    `[bundle-entries] OK: ${CONTRACTS.length} entry points import only what their contract allows, none of ${mapped} packages copies core, no import cycle in core's ${coreModules.length} modules, and a plain chat carries no session object.`,
);
