/**
 * Every public export is either NAMED in the documentation, or exempt on purpose.
 *
 * The rule this enforces was learned three times over: a capability that ships and
 * is mentioned nowhere is a capability nobody finds. `registerDefaultRenderers`,
 * `filesToAttachments()` and the composer toolbar were each rediscovered the hard
 * way — an external consumer built a workaround for something that already existed.
 * `check-element-examples.mjs` closed that for the 18 custom elements; this closes
 * it for the function and type surface.
 *
 * TWO TIERS, because the surface is not one thing.
 *
 * Tier 1 — core's VALUE exports: must be zero. That is the guarantee this guard
 * already made and it is not weakened here. Anything callable that core publishes
 * is on a page or in EXEMPT with a reason.
 *
 * Tier 2 — everything else, on a RATCHET: core's type-only exports, plus every
 * export of `@aparte/engine` and the four wrappers. Those were invisible to this
 * guard until now, for a mechanical reason: it read the names off a runtime
 * `import()` of the built JS, and TypeScript erases types at runtime. The wrappers
 * were not read at all. Reading the built `.d.ts` barrels sees both.
 *
 * Why a ratchet and not zero. The measurement when this landed was 41 unmentioned
 * across the five satellite barrels — including `AparteChatProps`, `AparteChatStore`
 * and `AparteSendEventDetail` (the first types a layout author opens), and the four
 * segment interfaces `AparteTextSegment` / `AparteCodeSegment` /
 * `AparteThinkingSegment` / `AparteTerminalSegment`, which are named on NO page at
 * all even though writing a custom renderer requires them. Demanding zero would be
 * a documentation lot wearing a guard's clothes, and it would be satisfied with
 * filler. What a ratchet buys is the thing that matters right now: the number is
 * visible, and a NEW component cannot add to it.
 *
 * The ratchet is two-sided, like the coverage floors: it fails when the count goes
 * UP, and it fails when the count drops well below its recorded maximum without the
 * maximum being lowered. A ceiling nobody lowers is a comment.
 *
 * Run by `pnpm gate`.
 */
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const DOCS = 'apps/docs/src/content/docs';

/** Published barrels, by package. `types` is the declaration entry each one ships. */
const BARRELS = [
    { pkg: '@aparte/core', types: 'packages/core/dist/index.d.ts', readme: 'packages/core/README.md' },
    { pkg: '@aparte/core/kit', types: 'packages/core/dist/kit.d.ts', readme: 'packages/core/README.md' },
    { pkg: '@aparte/core/drawing', types: 'packages/core/dist/drawing.d.ts', readme: 'packages/core/README.md' },
    { pkg: '@aparte/core/elements', types: 'packages/core/dist/elements.d.ts', readme: 'packages/core/README.md' },
    { pkg: '@aparte/core/logic', types: 'packages/core/dist/logic.d.ts', readme: 'packages/core/README.md' },
    { pkg: '@aparte/engine', types: 'packages/engine/dist/index.d.ts', readme: 'packages/engine/README.md' },
    { pkg: '@aparte/react', types: 'packages/wrappers/react/dist/index.d.ts', readme: 'packages/wrappers/react/README.md' },
    { pkg: '@aparte/react/kit', types: 'packages/wrappers/react/dist/kit.d.ts', readme: 'packages/wrappers/react/README.md' },
    { pkg: '@aparte/vue', types: 'packages/wrappers/vue/dist/index.d.ts', readme: 'packages/wrappers/vue/README.md' },
    { pkg: '@aparte/vue/kit', types: 'packages/wrappers/vue/dist/kit.d.ts', readme: 'packages/wrappers/vue/README.md' },
    { pkg: '@aparte/svelte', types: 'packages/wrappers/svelte/dist/index.d.ts', readme: 'packages/wrappers/svelte/README.md' },
    { pkg: '@aparte/svelte/kit', types: 'packages/wrappers/svelte/dist/kit/index.d.ts', readme: 'packages/wrappers/svelte/README.md' },
    { pkg: '@aparte/angular', types: 'packages/wrappers/angular/dist/types/aparte-angular.d.ts', readme: 'packages/wrappers/angular/README.md' },
    { pkg: '@aparte/angular/kit', types: 'packages/wrappers/angular/dist/types/aparte-angular-kit.d.ts', readme: 'packages/wrappers/angular/README.md' },
    { pkg: '@aparte/react-native', types: 'packages/wrappers/react-native/dist/index.d.ts', readme: 'packages/wrappers/react-native/README.md' },
    // The plugins, providers and locales, which were not measured at all — so
    // Tier 1's "a value export must be named somewhere" applied to core alone.
    { pkg: '@aparte/plugin-marked', types: 'packages/plugins/marked/dist/index.d.ts', readme: 'packages/plugins/marked/README.md' },
    { pkg: '@aparte/plugin-marked/streaming', types: 'packages/plugins/marked/dist/streaming.d.ts', readme: 'packages/plugins/marked/README.md' },
    { pkg: '@aparte/plugin-shiki', types: 'packages/plugins/shiki/dist/index.d.ts', readme: 'packages/plugins/shiki/README.md' },
    { pkg: '@aparte/plugin-katex', types: 'packages/plugins/katex/dist/index.d.ts', readme: 'packages/plugins/katex/README.md' },
    { pkg: '@aparte/plugin-katex/core', types: 'packages/plugins/katex/dist/core.d.ts', readme: 'packages/plugins/katex/README.md' },
    { pkg: '@aparte/plugin-mermaid', types: 'packages/plugins/mermaid/dist/index.d.ts', readme: 'packages/plugins/mermaid/README.md' },
    { pkg: '@aparte/plugin-mermaid/core', types: 'packages/plugins/mermaid/dist/core.d.ts', readme: 'packages/plugins/mermaid/README.md' },
    { pkg: '@aparte/plugin-cards', types: 'packages/plugins/cards/dist/index.d.ts', readme: 'packages/plugins/cards/README.md' },
    { pkg: '@aparte/plugin-cards/weather', types: 'packages/plugins/cards/dist/weather/index.d.ts', readme: 'packages/plugins/cards/README.md' },
    { pkg: '@aparte/plugin-cards/items', types: 'packages/plugins/cards/dist/items/index.d.ts', readme: 'packages/plugins/cards/README.md' },
    { pkg: '@aparte/plugin-cards/product', types: 'packages/plugins/cards/dist/product/index.d.ts', readme: 'packages/plugins/cards/README.md' },
    { pkg: '@aparte/plugin-cards/place', types: 'packages/plugins/cards/dist/place/index.d.ts', readme: 'packages/plugins/cards/README.md' },
    { pkg: '@aparte/plugin-cards/stats', types: 'packages/plugins/cards/dist/stats/index.d.ts', readme: 'packages/plugins/cards/README.md' },
    { pkg: '@aparte/plugin-cards/order', types: 'packages/plugins/cards/dist/order/index.d.ts', readme: 'packages/plugins/cards/README.md' },
    { pkg: '@aparte/plugin-cards/stock', types: 'packages/plugins/cards/dist/stock/index.d.ts', readme: 'packages/plugins/cards/README.md' },
    { pkg: '@aparte/plugin-cards/plan', types: 'packages/plugins/cards/dist/plan/index.d.ts', readme: 'packages/plugins/cards/README.md' },
    { pkg: '@aparte/plugin-cards/score', types: 'packages/plugins/cards/dist/score/index.d.ts', readme: 'packages/plugins/cards/README.md' },
    { pkg: '@aparte/plugin-cards/media', types: 'packages/plugins/cards/dist/media/index.d.ts', readme: 'packages/plugins/cards/README.md' },
    { pkg: '@aparte/plugin-cards/link', types: 'packages/plugins/cards/dist/link/index.d.ts', readme: 'packages/plugins/cards/README.md' },
    { pkg: '@aparte/plugin-echarts', types: 'packages/plugins/echarts/dist/index.d.ts', readme: 'packages/plugins/echarts/README.md' },
    { pkg: '@aparte/plugin-echarts/core', types: 'packages/plugins/echarts/dist/core.d.ts', readme: 'packages/plugins/echarts/README.md' },
    { pkg: '@aparte/plugin-chartjs', types: 'packages/plugins/chartjs/dist/index.d.ts', readme: 'packages/plugins/chartjs/README.md' },
    { pkg: '@aparte/plugin-chartjs/core', types: 'packages/plugins/chartjs/dist/core.d.ts', readme: 'packages/plugins/chartjs/README.md' },
    { pkg: '@aparte/plugin-streaming-markdown', types: 'packages/plugins/streaming-markdown/dist/index.d.ts', readme: 'packages/plugins/streaming-markdown/README.md' },
    { pkg: '@aparte/plugin-model-selector', types: 'packages/plugins/model-selector/dist/index.d.ts', readme: 'packages/plugins/model-selector/README.md' },
    { pkg: '@aparte/plugin-ask-user', types: 'packages/plugins/ask-user/dist/index.d.ts', readme: 'packages/plugins/ask-user/README.md' },
    { pkg: '@aparte/plugin-artifacts', types: 'packages/plugins/artifacts/dist/index.d.ts', readme: 'packages/plugins/artifacts/README.md' },
    { pkg: '@aparte/provider-openai-compat', types: 'packages/providers/ai/openai-compat/dist/index.d.ts', readme: 'packages/providers/ai/openai-compat/README.md' },
    { pkg: '@aparte/provider-openai-compat/presets', types: 'packages/providers/ai/openai-compat/dist/vendors.d.ts', readme: 'packages/providers/ai/openai-compat/README.md' },
    { pkg: '@aparte/provider-ai-sdk', types: 'packages/providers/ai/ai-sdk/dist/index.d.ts', readme: 'packages/providers/ai/ai-sdk/README.md' },
    { pkg: '@aparte/provider-transformers', types: 'packages/providers/ai/transformers/dist/index.d.ts', readme: 'packages/providers/ai/transformers/README.md' },
    // Three published packages the list had simply missed — the same hand-maintained-list
    // shape as check-node-import's SATELLITES, which omitted provider-scenario for the same
    // reason. A package absent from this array is not "exempt", it is unmeasured.
    { pkg: '@aparte/plugin-approval', types: 'packages/plugins/approval/dist/index.d.ts', readme: 'packages/plugins/approval/README.md' },
    { pkg: '@aparte/plugin-compaction', types: 'packages/plugins/compaction/dist/index.d.ts', readme: 'packages/plugins/compaction/README.md' },
    { pkg: '@aparte/plugin-triggers', types: 'packages/plugins/triggers/dist/index.d.ts', readme: 'packages/plugins/triggers/README.md' },
    { pkg: '@aparte/plugin-triggers/commands', types: 'packages/plugins/triggers/dist/commands.d.ts', readme: 'packages/plugins/triggers/README.md' },
    { pkg: '@aparte/plugin-titler', types: 'packages/plugins/titler/dist/index.d.ts', readme: 'packages/plugins/titler/README.md' },
    { pkg: '@aparte/plugin-storage-idb', types: 'packages/plugins/storage-idb/dist/index.d.ts', readme: 'packages/plugins/storage-idb/README.md' },
    { pkg: '@aparte/plugin-subagents', types: 'packages/plugins/subagents/dist/index.d.ts', readme: 'packages/plugins/subagents/README.md' },
    { pkg: '@aparte/plugin-diff', types: 'packages/plugins/diff/dist/index.d.ts', readme: 'packages/plugins/diff/README.md' },
    { pkg: '@aparte/plugin-terminal', types: 'packages/plugins/terminal/dist/index.d.ts', readme: 'packages/plugins/terminal/README.md' },
    { pkg: '@aparte/plugin-a2ui', types: 'packages/plugins/a2ui/dist/index.d.ts', readme: 'packages/plugins/a2ui/README.md' },
    { pkg: '@aparte/plugin-speech', types: 'packages/plugins/speech/dist/index.d.ts', readme: 'packages/plugins/speech/README.md' },
    { pkg: '@aparte/provider-scenario', types: 'packages/providers/ai/scenario/dist/index.d.ts', readme: 'packages/providers/ai/scenario/README.md' },
    { pkg: '@aparte/runner-ag-ui', types: 'packages/providers/agent/ag-ui/dist/index.d.ts', readme: 'packages/providers/agent/ag-ui/README.md' },
    { pkg: '@aparte/runner-n8n', types: 'packages/providers/agent/n8n/dist/index.d.ts', readme: 'packages/providers/agent/n8n/README.md' },
    // Published like the rest (`private` is unset), so its surface is measured here too
    // even though the package is a Node CLI rather than part of the browser library.
    { pkg: '@aparte/docs-mcp', types: 'packages/tools/docs-mcp/dist/index.d.ts', readme: 'packages/tools/docs-mcp/README.md' },
    { pkg: '@aparte/locales', types: 'packages/locales/all/dist/index.d.ts', readme: 'packages/locales/all/README.md' },
];

/** Core's runtime barrel — the only way to tell a value export from a type export. */
const CORE_VALUES = pathToFileURL('packages/core/dist/index.node.js').href;

/**
 * Exports that are deliberately NOT part of the documented surface.
 *
 * Two kinds only: interop a wrapper needs and an app never calls, and registry
 * plumbing whose public face is a different function that IS documented. Anything
 * else belongs on a page.
 */
const EXEMPT = new Map([
    ['APARTE_HOST_ATTR', 'wrapper interop: the attribute the wrappers stamp to bind a host; an app never writes it'],
    ['resolveConfig', 'per-instance config plumbing for component authors; the documented surface is the `config` prop'],
    ['detachConfig', 'the counterpart of attachConfig, same reason'],
    ['runWithConfig', 'used by render hooks to resolve the right instance; not called from app code'],
    ['contextConfig', 'the ambient read of the above, same reason'],
    ['collectRendererStyles', 'called by the components to inject renderer CSS; not an app entry point'],
    ['getSegmentRenderer', 'the read side of the documented registerSegmentRenderer'],
    ['unregisterSegmentRenderer', 'the remove side of the documented registerSegmentRenderer'],
    ['defaultSanitizer', 'the default value of the documented setHtmlSanitizer'],
    ['APARTE_DEFAULT_UI_EVENTS', 'wrapper interop: the DOM events every AparteUi forwards; an app never enumerates them'],
    ['applyElementProps', 'wrapper interop: the prop/attribute/event application every AparteUi shares; its four callers are the wrappers, an app never calls it'],
    ['AparteMessageRepository', 'the message store the viewport keeps internally; an app uses appendMessage/getMessages, never the store'],
]);

/**
 * Tier-2 ceiling per package: how many exports may be named nowhere.
 *
 * These are MEASUREMENTS, not targets. Lower them as pages get written; never raise
 * one to make a build pass — a new export that nobody documented is exactly what
 * this is here to stop.
 */
const MAX_UNMENTIONED = new Map([
    // The five below dropped when every element's events gained a TYPED detail and the
    // generated api reference gained a Type column to print it in. The detail
    // interfaces were exported all along; nothing named them anywhere a reader looks.
    // Core lost 17, and each wrapper exactly 4 — the four conversation/optgroup/select
    // detail types they re-export from core.
    // Ratcheted 80 → 76 when the guard was taught to read `.mdx`. It walked `.md`
    // only, so the whole component catalogue — the pages that name every element class,
    // every event-detail type and every segment interface — was invisible to it from
    // the day those pages stopped being `reference/api.md`. The exports were documented;
    // the guard could not see the documentation. Each wrapper drops for the same reason.
    // Ratcheted 76 → 66 by the generated events reference. It names every event-detail
    // interface in one place, which is ten types that were exported, typed in the event
    // map, and named on no page a reader opens.
    // Ratcheted 44 → 0 by the generated core API reference (reference/core/, TypeDoc), the
    // same credit the engine's reference gets; see the note below.
    ['@aparte/core', 0],       // of 220 exports checked
    ['@aparte/core/elements', 0],
    ['@aparte/react', 6],
    ['@aparte/vue', 2],
    ['@aparte/svelte', 3],
    ['@aparte/angular', 0],
    ['@aparte/react-native', 0],
    ['@aparte/engine', 0],      // of 39 — credited by the generated reference; see below
    // First measurement of these nine. They are VALUE exports a consumer calls —
    // `setupShikiProvider`, `askUserTool`, `createAiSdkProvider` — so they matter
    // more than a type, and the ratchet is only the first step: it makes the number
    // visible and stops it growing. Writing the pages is a lot of its own.
    ['@aparte/plugin-marked', 0],
    ['@aparte/plugin-marked/streaming', 0],
    ['@aparte/provider-openai-compat/presets', 0],
    ['@aparte/plugin-shiki', 0],   // its five types are named on the Markdown and code guide
    ['@aparte/plugin-katex', 0],
    ['@aparte/plugin-katex/core', 0],
    ['@aparte/plugin-mermaid', 0],
    ['@aparte/plugin-mermaid/core', 0],
    ['@aparte/plugin-cards', 0],
    ['@aparte/plugin-cards/weather', 0],
    ['@aparte/plugin-cards/items', 0],
    ['@aparte/plugin-cards/product', 0],
    ['@aparte/plugin-cards/place', 0],
    ['@aparte/plugin-cards/stats', 0],
    ['@aparte/plugin-cards/order', 0],
    ['@aparte/plugin-cards/stock', 0],
    ['@aparte/plugin-cards/plan', 0],
    ['@aparte/plugin-cards/score', 0],
    ['@aparte/plugin-cards/media', 0],
    ['@aparte/plugin-cards/link', 0],
    ['@aparte/plugin-echarts', 0],
    ['@aparte/plugin-echarts/core', 0],
    ['@aparte/plugin-chartjs', 0],
    ['@aparte/plugin-chartjs/core', 0],
    ['@aparte/plugin-streaming-markdown', 0],
    ['@aparte/plugin-model-selector', 2],
    ['@aparte/plugin-ask-user', 6],
    ['@aparte/plugin-artifacts', 0],
    ['@aparte/provider-openai-compat', 2],
    ['@aparte/provider-ai-sdk', 0],
    ['@aparte/provider-transformers', 1],
    // First measurement of the three barrels above, same as the nine before them: the
    // number is recorded so it cannot grow, and the pages are a lot of their own.
    // plugin-approval's twelve are the ones that matter — createApprovalPolicy,
    // getApprovalController, classifyTool and rulingFor are called by a consumer.
    ['@aparte/plugin-approval', 0],
    // plugin-compaction: every export is on its page — the four that matter
    // (setupCompaction, createCompactionSelector, transcriptForSummary, the budget) in a fence.
    ['@aparte/plugin-compaction', 0],
    // plugin-storage-idb: the factory and its two types, on the persistence guide.
    ['@aparte/plugin-storage-idb', 0],
    // plugin-subagents: every export is on its guide (/guides/sub-agents/) or its component page.
    ['@aparte/plugin-subagents', 0],
    // plugin-diff: every export is in its README and on its component page (/components/diff/).
    ['@aparte/plugin-diff', 0],
    // plugin-terminal: every export is in its README and on its component page (/components/terminal/).
    ['@aparte/plugin-terminal', 0],
    // plugin-a2ui: every export is in its README and on its guide (/guides/a2ui/).
    ['@aparte/plugin-a2ui', 0],
    // plugin-speech: every export is in its README, the calls and an engine of one's own on its page (/components/dictation/).
    ['@aparte/plugin-speech', 0],
    ['@aparte/provider-scenario', 1],
    // runner-ag-ui: the runner and its options, both on the AG-UI page.
    ['@aparte/runner-ag-ui', 0],
    // runner-n8n: the runner and its options, both on the n8n page.
    ['@aparte/runner-n8n', 0],
    ['@aparte/docs-mcp', 7],
    // locales: the nine languages, each named in the README's table.
    ['@aparte/locales', 0],
]);

/*
 * A NOTE ON WHAT COUNTS, because the fourth audit and this guard disagree, and the
 * disagreement is legitimate.
 *
 * `reference/engine.md` is a TypeDoc dump, and the corpus includes it — so all 39
 * engine exports read as documented. The audit's stricter view is that a generated
 * dump is not teaching: outside it only `runStreamAgent` appears in a code fence.
 * Both are defensible; the corpus keeps the generated references because they are
 * what a reader actually consults, and only the CHANGELOG is excluded (a release
 * note says a name existed, which is not the same as explaining it).
 *
 * Recording the disagreement rather than silently picking a side: if a future round
 * decides a TypeDoc dump does not count, this ceiling jumps by 36 and the fix is 36
 * pages, not a number.
 *
 * Core has a TypeDoc reference too since the docs were rewritten (reference/core/), and the
 * same holds: the 44 core exports it alone names would come back.
 */

/** How far below its ceiling a count may sit before the ceiling must be lowered. */
const MAX_SLACK = 3;

/**
 * A floor on the number of exports SEEN, not just on how many are unmentioned.
 *
 * Removing the `export *` follower drops the measured surface from 345 to 309 and
 * fails nothing, because the 36 it stops seeing all happened to be documented. So
 * the guard would quietly vouch for less and less. Two other guards in this repo
 * learned the same lesson the same way (`check-attr-escaping`'s SEEN_FLOOR,
 * `check-cross-refs`'s SCANNED_FLOOR): a collapsed count is the signature of a
 * broken matcher, and nothing else detects it.
 *
 * Measured 345 when this was written; the floor is that minus ~3%.
 */
const SEEN_FLOOR = 800;

/**
 * Names a `.d.ts` re-exports, from every export form TypeScript emits —
 * INCLUDING `export * from './x.js'`, which it follows into the referenced
 * declaration file.
 *
 * Without that, a barrel written entirely as star re-exports reads as almost empty:
 * `@aparte/engine`'s is five `export *` lines plus two explicit ones, so this
 * reported 4 names for a 39-name surface and then certified the package as "already
 * at zero unmentioned". A guard that cannot see a module's exports cannot vouch for
 * their documentation.
 */
function exportedNames(file, seen = new Set()) {
    if (seen.has(file)) return new Set();
    seen.add(file);
    const src = readFileSync(file, 'utf8');
    const names = new Set();

    for (const m of src.matchAll(/export\s+\*\s+from\s+'([^']+)'/g)) {
        const target = resolve(dirname(file), m[1].replace(/\.js$/, '.d.ts'));
        if (!existsSync(target)) continue;
        for (const n of exportedNames(target, seen)) names.add(n);
    }
    for (const m of src.matchAll(/export\s+(?:type\s+)?\{([^}]*)\}/g)) {
        for (const part of m[1].split(',')) {
            const name = part.trim().replace(/^type\s+/, '').split(/\s+as\s+/).pop()?.trim();
            if (name) names.add(name);
        }
    }
    for (const m of src.matchAll(/export\s+declare\s+(?:const|function|class|abstract\s+class)\s+([A-Za-z_$][\w$]*)/g)) names.add(m[1]);
    for (const m of src.matchAll(/export\s+(?:interface|type|enum)\s+([A-Za-z_$][\w$]*)/g)) names.add(m[1]);
    names.delete('default');
    return names;
}

function* walk(dir) {
    for (const name of readdirSync(dir)) {
        const path = join(dir, name);
        if (statSync(path).isDirectory()) yield* walk(path);
        // `.mdx` as well as `.md`. It was `.md` only, and that silently blinded the
        // guard to the entire component catalogue the day those pages became `.mdx`:
        // every element class, every event-detail type and every segment interface
        // read as undocumented, while the pages naming them sat right there.
        else if (path.endsWith('.md') || path.endsWith('.mdx')) yield path;
    }
}

/**
 * The changelog is not documentation, and counting it as such was a hole.
 *
 * A release note says a name EXISTED — past tense, about a version — and it is
 * exactly where an export's name appears when nobody ever wrote a page for it. So
 * an export could ship, be mentioned once in its own release entry, and satisfy
 * this guard forever while a reader had nowhere to learn what it does. Measured:
 * `AparteUiProps` and `AparteUiHandle` appear in the changelog and nowhere else.
 *
 * Only the changelog is dropped, not every generated page. The component catalogue
 * under `components/` and `reference/engine.md` are generated too, but from the
 * source's own hand-written JSDoc — they are the reference a reader actually consults.
 */
const NOT_DOCUMENTATION = ['changelog.md'];

/**
 * The generated pieces a page imports. A catalogue page writes its prose and imports its
 * tables from `src/generated/api/`, so the names in those tables are on the page a reader
 * opens without being in its source. A piece counts only when a page imports it: one that
 * nobody imports is on no page.
 */
function importedPieces(pages) {
    const out = new Set();
    for (const page of pages) {
        for (const m of readFileSync(page, 'utf8').matchAll(/^import\s+\w+\s+from\s+'([^']*\/generated\/[^']+\.mdx)'/gm)) {
            const target = resolve(dirname(page), m[1]);
            if (existsSync(target)) out.add(target);
        }
    }
    return [...out];
}

const pages = [...walk(DOCS)];
const corpus = [...pages, ...importedPieces(pages), 'README.md', ...BARRELS.map(b => b.readme).filter(existsSync)]
    .filter(f => !NOT_DOCUMENTATION.some(n => f.endsWith(n)))
    .map(f => readFileSync(f, 'utf8'))
    .join('\n');

/**
 * WORD-BOUNDARY matching, not `corpus.includes(name)`.
 *
 * A substring test credits a shorter export whenever a longer documented name
 * contains it: `AparteConversationList` was passing on the strength of
 * `AparteConversationListItem`, `AparteElicitation` on
 * `AparteElicitationField`. Four core exports were counted as documented purely
 * that way — the guard's own leniency, not anybody's page.
 */
const mentioned = (name) => new RegExp(`(?<![A-Za-z0-9_$])${name}(?![A-Za-z0-9_$])`).test(corpus);

const problems = [];
const report = [];

// ── tier 1: core's value exports, strict ─────────────────────────────────
const coreValues = Object.keys(await import(CORE_VALUES)).filter(n => n !== 'default');
const missingValues = coreValues.filter(n => !EXEMPT.has(n) && !mentioned(n));
if (missingValues.length) {
    problems.push(
        `${missingValues.length} core VALUE export(s) named in no docs page:\n`
        + missingValues.map(n => `      ${n}`).join('\n')
        + '\n    Name it on a page (a table row is enough), or add it to EXEMPT WITH A REASON.',
    );
}
const staleExemptions = [...EXEMPT.keys()].filter(n => !coreValues.includes(n));
if (staleExemptions.length) {
    problems.push(
        `${staleExemptions.length} exemption(s) for exports that no longer exist:\n`
        + staleExemptions.map(n => `      ${n}`).join('\n')
        + '\n    Remove them, so the table keeps describing the real surface.',
    );
}

// ── tier 2: everything the runtime import cannot see ─────────────────────
const valueSet = new Set(coreValues);
for (const b of BARRELS) {
    if (!existsSync(b.types)) {
        problems.push(`${b.pkg}: no declaration barrel at ${b.types} — build the packages before running this guard.`);
        continue;
    }
    const all = [...exportedNames(b.types)].sort();
    // Core's value exports are tier 1; do not count them twice.
    const scope = b.pkg === '@aparte/core' ? all.filter(n => !valueSet.has(n)) : all;
    const missing = scope.filter(n => !EXEMPT.has(n) && !mentioned(n));
    const ceiling = MAX_UNMENTIONED.get(b.pkg) ?? 0;
    report.push({ pkg: b.pkg, total: all.length, scoped: scope.length, missing, ceiling });

    if (missing.length > ceiling) {
        problems.push(
            `${b.pkg}: ${missing.length} export(s) named in no docs page, ceiling is ${ceiling}.\n`
            + missing.map(n => `      ${n}`).join('\n')
            + '\n    Name them on a page, or — only if this is a deliberate widening of the\n'
            + '    surface — raise the ceiling in MAX_UNMENTIONED and say why in the commit.',
        );
    } else if (ceiling - missing.length > MAX_SLACK) {
        problems.push(
            `${b.pkg}: ceiling is ${ceiling} but only ${missing.length} are unmentioned — `
            + `${ceiling - missing.length} of slack.\n`
            + `    Lower it to ${missing.length}. A ceiling nobody lowers cannot fail, which is\n`
            + '    how a whole undocumented surface stayed invisible until it was measured.',
        );
    }
}

if (problems.length) {
    console.error(`\n[export-mentions] ${problems.length} problem(s):\n`);
    for (const p of problems) console.error(`  - ${p}\n`);
    console.error('Measured:');
    for (const r of report) console.error(`  ${r.pkg.padEnd(18)} ${String(r.missing.length).padStart(3)} unmentioned of ${r.scoped} checked (ceiling ${r.ceiling})`);
    console.error('');
    process.exit(1);
}

const documented = coreValues.length - EXEMPT.size;
const tier2 = report.reduce((s, r) => s + r.scoped, 0);
if (tier2 < SEEN_FLOOR) {
    console.error(
        `\n[export-mentions] only ${tier2} exports seen across ${BARRELS.length} barrels `
        + `(floor ${SEEN_FLOOR}).\n`
        + 'A collapsed count means the declaration reader is broken, not that the surface\n'
        + 'shrank. Check that `export *` is still being followed.\n',
    );
    process.exit(1);
}
const unmentioned = report.reduce((s, r) => s + r.missing.length, 0);
console.log(
    `[export-mentions] OK: ${documented} core value exports named in the docs, ${EXEMPT.size} exempt with a reason; `
    + `${tier2} type/wrapper exports across ${BARRELS.length} barrels, ${unmentioned} unmentioned and under their ceilings.`,
);
