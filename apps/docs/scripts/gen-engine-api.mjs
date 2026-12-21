/*
 * Generates the @aparte/engine API reference (reference/engine.md) from the
 * package's TypeScript source + JSDoc via TypeDoc (typedoc-plugin-markdown, a
 * single-file "modules" strategy). Runs before `astro dev` / `astro build` like
 * the other gen scripts. Mirrors gen-api-ref.mjs: generate, then wrap with
 * Starlight frontmatter + an auto-generated banner. Never edit the output by hand.
 */
import { execSync } from 'node:child_process';
import { readFileSync, rmSync, existsSync, mkdirSync } from 'node:fs';
import { writeIfChanged, wroteOrNot } from './write-if-changed.mjs';
import { badgeExports } from './lib/since.mjs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { referenceOrder } from './reference-order.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const docsRoot = resolve(here, '..');
// Outside src/content/docs on purpose — see the `out` comment in
// typedoc.engine.json: TypeDoc's bare README.md has no Starlight frontmatter,
// and a running `astro dev` that sees it inside the collection dies.
const OUT_DIR = resolve(docsRoot, '.typedoc/engine');
const REF_DIR = resolve(docsRoot, 'src/content/docs/reference');
const OUT = resolve(REF_DIR, 'engine.md');

// 1. Clean + run TypeDoc (writes OUT_DIR/README.md).
rmSync(OUT_DIR, { recursive: true, force: true });
try {
    execSync('npx --no-install typedoc --options typedoc.engine.json', { cwd: docsRoot, stdio: 'pipe' });
} catch (err) {
    // TypeDoc exits non-zero only on real errors (warnings are fine); surface them.
    process.stderr.write(err.stdout?.toString?.() ?? '');
    process.stderr.write(err.stderr?.toString?.() ?? '');
    throw err;
}

const generated = resolve(OUT_DIR, 'README.md');
if (!existsSync(generated)) {
    throw new Error(`[gen-engine-api] TypeDoc produced no README.md in ${OUT_DIR}`);
}

// 2. Flatten to a single reference/engine.md with Starlight frontmatter.
let md = readFileSync(generated, 'utf8').replace(/^#\s+.*\n+/, ''); // drop the leading H1 (title comes from frontmatter)
rmSync(OUT_DIR, { recursive: true, force: true });
if (!existsSync(REF_DIR)) mkdirSync(REF_DIR, { recursive: true });

const front = `---
title: "@aparte/engine — API reference"
description: Generated reference for @aparte/engine — runStreamAgent and its stream events.
sidebar:
  order: ${referenceOrder("engine.md")}
---

<!-- AUTO-GENERATED from packages/engine/src (TypeDoc) by apps/docs/scripts/gen-engine-api.mjs — do not edit by hand. Run \`pnpm --filter @aparte-workspace/docs gen:engine-api\` to refresh. -->\n

`;
console.log(`[gen-engine-api] ${wroteOrNot(writeIfChanged(OUT, front + badgeExports(md.split('\n'), '@aparte/engine').join('\n')))} ${OUT}`);
