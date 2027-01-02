import { defineConfig } from 'vitest/config';

// Root test config. Each package adds its own vitest.config.ts as it lands;
// this catches any root-level specs and keeps `pnpm test` green while empty.
const config = defineConfig({
  test: {
    globals: true,
    environment: 'jsdom',
    // Vitest 2 runs each file in a CHILD PROCESS (the `forks` pool became the
    // default in 2.0), and each one boots its own jsdom. Unbounded, that is
    // `cpus - 1` processes — 31 on a 32-thread machine, for a suite whose actual
    // test time is ~7s: the rest is per-worker startup, so the extra workers buy
    // seconds and cost gigabytes. Measured here: 31 workers 13s · 16 workers 15s ·
    // 8 workers 17s · 4 workers 24s. Half the machine is the sweet spot and leaves
    // the other half to the human running it.
    //
    // CI is left unbounded: the runner exists to run this, and its 2-4 cores make
    // a percentage cap actively harmful. `minWorkers` must be lowered too — vitest
    // errors out if the default minimum ends up above the maximum.
    ...(process.env.CI ? {} : { minWorkers: 1, maxWorkers: '50%' }),
    // Do NOT set `isolate: false`. The suite depends on per-file isolation, and
    // that is measured rather than assumed: `vitest run --no-isolate` fails 6 tests
    // across 4 files today — the two barrels' export-parity check, the lazy
    // renderer install, the viewport's re-parent listener count, and the composer's
    // drag-drop pair. None is a product bug; all four are state a previous file left
    // behind in a shared worker (a registered renderer, an attached listener, a
    // module registry seen once instead of twice).
    //
    // It is written down because an audit recorded one run with 74 failures across 8
    // files — the four Angular specs among them — that was never reproduced in five
    // reruns. Sharing a worker produces exactly that shape, and `isolate: false` is
    // the switch that would cause it. If that run ever recurs, start here.

    include: ['packages/**/*.{test,spec}.ts'],
    exclude: ['**/node_modules/**', '**/dist/**'],
    passWithNoTests: true,
    coverage: {
      provider: 'v8',
      // EVERY published package is measured. Gating only core+engine was assumed
      // necessary to avoid "dilution" by the thin packages — measuring proved the
      // opposite (the global numbers went UP when they were included), so the
      // blind spot cost coverage instead of protecting it.
      include: ['packages/**/src/**/*.{ts,tsx}'],
      exclude: [
        '**/*.{test,spec}.{ts,tsx}',
        '**/__tests__/**',
        '**/*.d.ts',
        '**/*.contract.ts',
        // Wrapper glue that only a browser can execute meaningfully (SFC/APF
        // templates, Angular DI wiring) — the E2E suite is what covers it.
        'packages/wrappers/**/*.svelte',
        // Material's components, drawn in a browser alone: `e2e/tests/kit-*.spec.ts`, 129 tests in three engines.
        'packages/wrappers/kit-material/src/**',
        // Tested by Jest, the only runner React Native supports (`pnpm test:native`): Vitest runs none of it.
        'packages/wrappers/react-native/**',
      ],
      // `json-summary` is what `check:coverage-floors` reads. Without it the per-glob
      // numbers are printed only when a threshold FAILS — which is exactly the moment
      // they are least useful for calibrating one, and the reason two of these floors
      // drifted 14 and 21 points below their measurement without anyone noticing.
      reporter: ['text-summary', 'text', 'html', 'json-summary'],
      // The floor, and the reason it is written like this.
      //
      // It used to be `lines: 68` with a comment saying "~2pt under the current
      // 70.7%". Coverage then rose to 75.8% and the floor never moved, leaving
      // EIGHT points of slack — enough that deleting the largest rendering suite in
      // the repo (791 lines, 77 tests) still exited 0. A ratchet that is never
      // raised is not a ratchet, it is a comment.
      //
      // Measured 2026-08-22, after the audit-remediation lot: 81.06 lines/statements,
      // 80.88 branches, 76.26 functions. The floors below sit ~1pt under that.
      //
      // No `autoUpdate` on purpose: it would rewrite this file during a test run,
      // and `pnpm release` refuses to publish from a dirty tree. The practical
      // mitigation is that `pnpm gate` now runs coverage, so the real number is in
      // front of whoever changes it, every time.
      //
      // Per-GLOB floors on the two directories the audit named, so a thin module
      // cannot hide entirely behind the 81% global average.
      //
      // NOT per-file: an earlier version of this comment claimed `perFile`, which is
      // neither set here nor what a glob threshold does — Vitest pools a glob into one
      // figure, so `stream-adapter.ts` could still fall a long way while the client
      // aggregate holds. Real per-file enforcement needs `thresholds.perFile: true`
      // globally, which the renderers at 33% cannot meet today. The tighter aggregate
      // floors below are what is actually enforced, and they are set from the MEASURED
      // value minus a point — a follow-up audit proved the old client floor of 70
      // decorative by deleting all four client suites this lot added (462 lines, 14
      // tests) and staying green.
      thresholds: {
        // Raised 81 -> 83 / 77 -> 79 by the segment-identity lot: the two-owner
        // suite, the real-stream stamping test and the renderer-additivity tests
        // moved the global to 84.67% lines and 80.05% functions. The ratchet guard
        // asked for it — that is what a two-sided floor is for.
        // Raised 85 -> 87 on 2026-08-28: `@aparte/docs-mcp` (fully covered) and the
        // `copyText` fallback moved the global to 88.02%; the ratchet asked again.
        // Raised 87 -> 89 on 2026-08-29 by the layout lot: `<aparte-split>` (49 tests
        // over a pure geometry module and the element) and the settle suites moved the
        // global to 90.20%. The ratchet asked a third time.
        // Raised 89 -> 91 on 2026-09-02 by the UI kit audit: some fifty stylesheet and
        // jsdom suites (the height scale, the type ramp, the focus ring, the rails, the
        // specimens) moved the global to 92.17%. The ratchet asked a fourth time.
        // 95 -> 97 with the six places drawn by a kit (2026-12-23): 98.03% measured.
        lines: 97,
        statements: 97,
        // Raised with the typed element directives: 19 directives with a setter per
        // attribute and a listener per event moved the function and branch numbers, and
        // the table-driven suite in
        // `packages/wrappers/angular/src/lib/__tests__/element.directives.spec.ts`
        // exercises the whole surface rather than a sample.
        // Functions 81 -> 83 with D7 (2026-08-29): the artifact code that left core was
        // its least-covered; measured 84.09% after. The ratchet asked for it.
        functions: 95,
        // Branches 85 -> 87 with the echo lot (2026-08-31): the client-echo suite
        // (both echo modes, the unreadable-file failure path) and the scenario
        // orphan-tool warning moved the global to 88.05%; the ratchet asked.
        // 87 -> 89 with the providers lot (2026-10-21): 90.06% measured.
        branches: 93,
        // Set from the MEASURED aggregate minus a point, not from a round number.
        // A follow-up audit proved the previous 70/70/70/65 decorative: it deleted
        // all four client suites this remediation added — 462 lines, 14 tests — and
        // the gate stayed GREEN, because the glob sat 10 to 22 points above its own
        // floor. A floor with that much slack is the same defect as the global 68
        // it was introduced to fix.
        // Raised 82 -> 85 by the audit-4 remediation suites (config scoping, the
        // error that keeps its reply, tool-approval scoping): measured 85.75%. The
        // ratchet guard is what asked for it — it compares floor to measurement and
        // refuses more than 3 points of slack, in either direction.
        // Branches LOWERED 95 -> 81 by D1 (2026-08-28): the inline stream loop — some
        // 400 lines, and the branch-densest code in the glob, with the parity suite over
        // every one of its paths — moved to `@aparte/engine`, whose `stream-run.ts` now
        // measures 95.34% branches on its own. What the client keeps is the glue around
        // that loop, which the suites reach less densely: measured 82.31%. Lines held
        // (86.99%), and functions rose to 98.08%, so 95 -> 97 — the ratchet asked.
        // Branches 81 -> 90 on 2026-08-29: the approval-policy suite (mid-turn policy, deny
        // without a reason, the host resolver with the bypassing verdict) and the issue #29
        // gate fixture moved the measurement to 91.56%; the two-sided ratchet asked.
        // Lines/statements 85 -> 87 with D7 (2026-08-29): the artifact-hint promotion and
        // the artifact lifecycle dispatcher left the client; measured 88.03% after.
        // Lines/statements 87 -> 90 and branches 90 -> 93 with the echo lot
        // (2026-08-31): the echo suite covers both modes, the attachment ride and
        // the FileReader failure path — measured 91.71 / 94.05; the ratchet asked.
        // Lines/statements 90 -> 93 on 2026-09-02: the client suites added since
        // (the echo modes, the superseded reply, the two-chats scoping) moved the
        // measurement to 94.24%, and 4.2 points of slack is a floor that cannot fail.
        // The two-sided ratchet asked; that is what it is for.
        // Branches 93 -> 95 with the server-loop lot (2026-09-26): the resume suites
        // (pause, Stop in the wait, the cap, the resume history) measured 96.93%.
        // Lines and statements 93 -> 95 with #100 (2026-10-11): the page-without-provider suites
        // measured 96.93%.
        // Branches 97 -> 95 on 2026-12-23: the turn itself, the densest code of the glob and the
        // most tested, left for `session/`, which has a floor of its own below. What stays here
        // finds the chat an event is for: measured 95.37%.
        'packages/core/src/client/**': { lines: 97, statements: 97, functions: 97, branches: 95 },
        // One chat's messages, its turns and what writes a reply. Measured 98.89 / 95.15 / 96.66.
        'packages/core/src/session/**': { lines: 97, statements: 97, functions: 96, branches: 96 },
        // The renderers sit at 53.6% lines, which is the thinnest area in the
        // package and the reason a per-glob floor was needed at all: the 81% global
        // average was hiding it completely. The floor is set at the MEASURED value
        // minus a point rather than at an aspiration — a threshold nobody meets is
        // a threshold that gets lowered, and writing filler tests to reach 70 would
        // buy a number instead of coverage. What it does buy today is that this
        // number can no longer go DOWN, which it silently could before.
        // Raised 56 -> 58 when the nine built-ins became nine files: the split moved
        // code out of one thinly-covered module into files the existing tests reach,
        // and measured coverage went to 59.11%. The ratchet guard caught the slack.
        // Functions raised 73 -> 76 by the renderer-style re-injection test of the
        // audit-4 lot: measured 76.92%. Same guard, same reason.
        // Lines/statements raised 58 -> 61 when the reasoning block became prose that
        // follows its own stream: nine tests over a renderer that had four, measured
        // 61.93%. The guard asked for it, which is the whole point of a two-sided
        // ratchet — a floor four points under the real number cannot fail.
        // Raised 61 -> 64 lines/statements and 76 -> 79 functions by the
        // segment-identity lot: the additivity suite and the code-copy test reach
        // paths nothing exercised (both registration entry points, a copy handler
        // after an update), measured 65.53% / 80.60%.
        // Raised 64 -> 70 lines/statements by the localisation lot, and the RATCHET
        // asked for it: 7.8 points of slack after the download-button tests and the
        // clock tests reached the artifact card's save path and the bubble's
        // timestamp. Measured 71.75%. Functions and branches stay where they are —
        // 81.69% and 72.61%, both inside the three-point band already.
        // Raised 73 -> 75 lines/statements by the incremental-streaming lot: the four
        // bubble tests for the plain-content path and the three for a custom segment's
        // fallback reach the write-side of the markdown seam and the unrendered-segment
        // branch, measured 76.35%. The ratchet asked for it — 3.3 points of slack is a
        // floor that cannot fail. Functions and branches stay: 85.53% and 74.93%, both
        // already inside the band.
        // Functions raised 83 -> 85 after the audit lots of 2026-08-28 (the pipeline-waiting
        // renderer left with D2): measured 86.11%. The ratchet asked for it.
        // All four raised at once by D7 (2026-08-29): the artifact card, its binary path
        // and its preview builder — ~1 200 lines, the least-covered code in the glob —
        // left for `@aparte/plugin-artifacts`, and what stays measures 95.53% lines /
        // statements, 97.67% functions, 81.55% branches. 75/75/85/72 -> 94/94/96/80, each
        // ~1.5 points under the measurement, as the ratchet asked.
        // Branches 87 -> 89 (2026-12-24): the tests of what a message draws as it now is.
        'packages/core/src/renderers/**': { lines: 96, statements: 96, functions: 98, branches: 89 },

        // ── A floor per PUBLISHED PACKAGE ────────────────────────────────────
        //
        // The two globs above guard the two areas an audit had already looked at,
        // and two of the best-covered in the repo. Everything else answered only to
        // the global average — and an average over ~120 files cannot see one area:
        // `plugins/artifacts` sat at 78% lines / 72% branches and `wrappers/angular`
        // at 62% functions with all four global numbers comfortably green, because
        // deleting a small package's tests moves a repo-wide average by a fraction
        // of a point.
        //
        // So there is now one threshold over the WHOLE `src` of every package this
        // repo publishes, `packages/core/src/**` included — a glob over a
        // sub-directory does not floor its parent, which is exactly the shape that
        // left the other ~100 files of core unfloored. The list is asserted against
        // the same corpus `check-dist-freshness` walks, in
        // `scripts/__tests__/check-coverage-floors.test.ts`, so a new package cannot
        // land without one.
        //
        // Every number below is the MEASURED value minus a point, the rule this file
        // already states, and `check-coverage-floors` keeps it that way from both
        // sides: under the floor fails, and more than three points over it fails too.
        // Measured 2026-09-02 by `vitest run --coverage`. The low FUNCTION floors on
        // the wrappers (41-47) are not a target, they are the truth: a wrapper's
        // functions are mostly framework-invoked template closures, and a floor set
        // where nobody stands is a floor that gets lowered.
        // Engine branches 93 -> 95 with the server-loop lot (2026-09-26): the deferral
        // suite measured 96.64%, and the ratchet asked.
        // Core functions 92 -> 94 (2026-10-25): the wrappers-native lot's renderer-lifecycle,
        // defer-hydration and echo tests; the ratchet asked.
        'packages/core/src/**': { lines: 97, statements: 97, functions: 96, branches: 94 },
        'packages/engine/src/**': { lines: 99, statements: 99, functions: 99, branches: 95 },
        'packages/locales/all/src/**': { lines: 99, statements: 99, functions: 99, branches: 99 },
        'packages/plugins/approval/src/**': { lines: 97, statements: 97, functions: 99, branches: 97 },
        'packages/plugins/artifacts/src/**': { lines: 95, statements: 95, functions: 96, branches: 86 },
        'packages/plugins/ask-user/src/**': { lines: 96, statements: 96, functions: 94, branches: 89 },
        // plugin-cards (2026-10-31): measured 99.07 / 94.87 / 98.84 over the kit and eleven cards.
        'packages/plugins/cards/src/**': { lines: 98, statements: 98, functions: 98, branches: 94 },
        // plugin-chartjs (2026-10-31): measured 100 / 94.92 / 97.40 on a stand-in Chart.js (jsdom draws nothing).
        'packages/plugins/chartjs/src/**': { lines: 99, statements: 99, functions: 97, branches: 94 },
        'packages/plugins/compaction/src/**': { lines: 97, statements: 97, functions: 97, branches: 93 },
        // plugin-a2ui (2026-12-11): measured 98.23 / 85.71 / 95.83 when the package landed (the barrel counts 0).
        'packages/plugins/a2ui/src/**': { lines: 97, statements: 97, functions: 95, branches: 84 },
        // plugin-diff (2026-11-14): measured 98.97 / 91.62 / 97.84 when the package landed.
        'packages/plugins/diff/src/**': { lines: 98, statements: 98, functions: 98, branches: 92 },
        // plugin-echarts (2026-10-31): measured 99.74 / 95.27 / 97.37 on a stand-in ECharts.
        'packages/plugins/echarts/src/**': { lines: 99, statements: 99, functions: 97, branches: 94 },
        // plugin-katex (2026-10-27): measured 100 / 91.48 / 100 on the real KaTeX.
        // 99 when it was a stylesheet and one module. The select, its groups and the ring came from core on 2026-12-25 with
        // the tests they had (94.8 / 89.65 / 93.24 there), and those of a row, a group and the server's file were added.
        'packages/plugins/kit/src/**': { lines: 97, statements: 97, functions: 99, branches: 92 },
        'packages/plugins/katex/src/**': { lines: 99, statements: 99, functions: 99, branches: 92 },
        'packages/plugins/marked/src/**': { lines: 99, statements: 99, functions: 99, branches: 99 },
        // plugin-mermaid (2026-10-27): measured 97.42 / 76.92 / 91.66 on a stand-in Mermaid (jsdom lays nothing out).
        'packages/plugins/mermaid/src/**': { lines: 99, statements: 99, functions: 99, branches: 85 },
        'packages/plugins/model-selector/src/**': { lines: 97, statements: 97, functions: 95, branches: 95 },
        'packages/plugins/shiki/src/**': { lines: 99, statements: 99, functions: 99, branches: 96 },
        // plugin-speech (2026-12-30): measured 98.59 / 91.62 / 96.9 on a scripted recogniser and recorder.
        'packages/plugins/speech/src/**': { lines: 97, statements: 97, functions: 95, branches: 90 },
        'packages/plugins/streaming-markdown/src/**': { lines: 99, statements: 99, functions: 99, branches: 99 },
        // plugin-subagents (2026-11-12): measured 100 / 92.99 / 98.48 when the package landed;
        // 99.9 / 92.98 / 99.08 with the transcript and the standalone view.
        'packages/plugins/subagents/src/**': { lines: 99, statements: 99, functions: 98, branches: 91 },
        // plugin-terminal (2026-12-25): measured 99.68 / 95.44 / 95.65 when the package landed.
        'packages/plugins/terminal/src/**': { lines: 98, statements: 98, functions: 96, branches: 94 },
        'packages/plugins/titler/src/**': { lines: 99, statements: 99, functions: 99, branches: 99 },
        // plugin-triggers (2026-11-09): the menu's placement needs a real layout, proved in e2e.
        'packages/plugins/triggers/src/**': { lines: 96, statements: 96, functions: 94, branches: 90 },
        // Measured 2026-11-01 when the package landed: 100 lines, 92.2 branches, 94.1 functions.
        'packages/plugins/storage-idb/src/**': { lines: 99, statements: 99, functions: 92, branches: 94 },
        // runner-ag-ui (2026-10-11): measured 98.79 / 100 / 85.71 with the review's tests and the wire's.
        'packages/providers/agent/ag-ui/src/**': { lines: 97, statements: 97, functions: 99, branches: 90 },
        // runner-n8n (2026-10-25): measured 100 / 98.93 / 100 against answers recorded from n8n 2.35.7.
        'packages/providers/agent/n8n/src/**': { lines: 99, statements: 99, functions: 99, branches: 97 },
        'packages/providers/ai/ai-sdk/src/**': { lines: 97, statements: 97, functions: 99, branches: 93 },
        'packages/providers/ai/openai-compat/src/**': { lines: 96, statements: 96, functions: 97, branches: 95 },
        'packages/providers/ai/scenario/src/**': { lines: 98, statements: 98, functions: 99, branches: 90 },
        // Measured 78.04 by the full run after the worker moved to a stable path (its new
        // construction path is exercised by the published-shape test, not by a run): a
        // point under that, as every floor here.
        'packages/providers/ai/transformers/src/**': { lines: 77, statements: 77, functions: 85, branches: 87 },
        'packages/tools/docs-mcp/src/**': { lines: 93, statements: 93, functions: 85, branches: 89 },
        'packages/wrappers/angular/src/**': { lines: 93, statements: 93, functions: 80, branches: 89 },
        // React functions 53 -> 57 (2026-10-11): the controlled-mode echo tests (#97's
        // sequence) reach the host binding's emit path; measured 58.90%, and the ratchet asked.
        'packages/wrappers/react/src/**': { lines: 98, statements: 98, functions: 89, branches: 96 },
        // Svelte functions 67 -> 90 (2026-12-24): the component in Svelte 4 syntax left, and with it the
        // closures its compiler wrote and nothing called; measured 91.11%.
        'packages/wrappers/svelte/src/**': { lines: 97, statements: 97, functions: 90, branches: 92 },
        'packages/wrappers/vue/src/**': { lines: 97, statements: 97, functions: 71, branches: 97 },
      },
    },
  },
});

// CI runs the suite in shards and judges the floors once, on the merged coverage
// (`vitest run --merge-reports --coverage`): a shard sees a third of the tests, so its own
// figures are meaningless against them.
if (process.env.APARTE_TEST_SHARD && config.test?.coverage) delete config.test.coverage.thresholds;

export default config;
