/*
 * Generates the "CSS variables" reference page. Runs before `astro dev` /
 * `astro build` (see package.json), so the reference cannot drift from the code.
 *
 * ## Two halves, because one of them was missing
 *
 * The page used to be built from the FIRST `:root, :host { … }` block of
 * `aparte.css` alone, and its own text promised "every `--aparte-*` theme
 * variable". It was not. Twenty-four tokens that core actually READS never appear
 * in a `:root` declaration at all — they exist only as `var(--x, default)` reads,
 * and the whole `aparte-select` surface (fourteen), the progress spinner (four),
 * the conversation-archive controls (four), plus `--aparte-composer-control-size`
 * (which the theming guide documents BY NAME), `--aparte-surface-4` and
 * `--aparte-send-disabled-bg` are all in that shape. A guarantee stated that
 * strongly is worse than no guarantee.
 *
 * Worse, one of them was documented and the other thirteen were not:
 * `--aparte-select-min-width` IS declared in `:root`, so a reader saw select
 * tokens in the reference and reasonably concluded the list was complete.
 *
 * So there are two passes now:
 *
 *   1. The `:root` blocks — they carry the group comments and the per-token notes,
 *      which is structure no sweep could reconstruct. Note the plural: the palette
 *      used to be one block, and the derived layer was split out of it so it could
 *      be re-declared at every themed anchor. A generator that stopped at the FIRST
 *      block silently dropped the ten tokens declared in the second one and read
 *      with no fallback default — `--aparte-radius-bubble` among them — so they fell
 *      through both passes and vanished from this page entirely.
 *   2. A sweep of every stylesheet and every template-literal style under
 *      `packages/core/src` for `var(--aparte-*, default)` reads, listing the
 *      tokens that have no `:root` declaration under their own heading.
 *
 * Deliberately NOT the alternative fix: declaring those twenty-four in `:root`.
 * That is a runtime change made for a documentation goal, and it would flatten
 * fallbacks that legitimately differ by context — `--aparte-select-bg` falls back
 * to `var(--aparte-surface-1, #fff)` in light and `#1e293b` in dark. Custom
 * properties inherit, so overriding an undeclared token on `:root` already works;
 * what was missing was only ever the documentation.
 *
 * The pass also flags the reverse defect, which nothing could see before: tokens
 * DECLARED in `:root` that nothing aparté ships reads — core AND the plugins, because
 * the "palette only" marker is a claim about the whole library and it was being made
 * from core alone (see the `unread` docblock below for what that cost). Run the script
 * to count them rather than trusting this line; it prints the figure. Some are palette
 * bases a consuming app applies itself (`--aparte-bg`, and core paints no page
 * background on purpose), some are unused steps of a documented scale, and some are
 * knobs that quietly do nothing. Marking them keeps the page from promising a control
 * that has no effect, without guessing which is which.
 *
 * A token core sets at runtime via `style.setProperty` is excluded: it is an
 * internal channel, not a knob. Exactly one qualifies (`--aparte-fw-spacer`), and
 * it is detected rather than listed.
 *
 * Output (git-ignored, always regenerated):
 *   src/content/docs/reference/css-variables.md
 */
import { existsSync, readFileSync, readdirSync, statSync, mkdirSync } from 'node:fs';
import { writeIfChanged, wroteOrNot } from './write-if-changed.mjs';
import { SINCE_LEGEND, sinceBadge } from './lib/since.mjs';
import { dirname, resolve, relative, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BETWEEN_SHEETS, coreStylesheets } from '../../../scripts/core-stylesheets.mjs';
import { referenceOrder } from './reference-order.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const CORE_SRC = resolve(here, '../../../packages/core/src');
const KIT_SRC = resolve(here, '../../../packages/plugins/kit/src');
const PLUGINS = resolve(here, '../../../packages/plugins');

/** Every `packages/plugins/<name>/src`, for the "palette only" pass only. */
function pluginSourceDirs() {
  const out = [];
  for (const name of readdirSync(PLUGINS)) {
    const src = join(PLUGINS, name, 'src');
    try {
      if (statSync(src).isDirectory()) out.push(src);
    } catch {
      // A plugin without a `src/` (or a stray file in the folder) simply contributes none.
    }
  }
  /** A floor, like every other corpus here: a sweep that reads nothing is not a pass. */
  if (out.length < 6) {
    console.error(`[gen-css-vars] found only ${out.length} plugin source dir(s) under ${PLUGINS},`
      + ' floor is 6. The layout moved and the "palette only" marker would go back to lying.');
    process.exit(1);
  }
  return out;
}
/**
 * BOTH theme sheets, in the order `src/index.ts` imports them. Reading one was enough
 * until the tokens moved to `theme.css`: the generator kept pointing at `aparte.css`
 * and reported 6 declared tokens instead of 286 — a corpus picked by path, silently
 * shrinking, exactly the failure this file's own header describes.
 */
const CSS_SHEETS = coreStylesheets();
const OUT = resolve(here, '../src/content/docs/reference/css-variables.md');

const css = CSS_SHEETS.map((p) => readFileSync(p, 'utf8')).join(String.fromCharCode(10));
/** A floor, not decoration: if the corpus collapses again, this says so instead of
 *  quietly publishing a shorter page. */
const DECLARED_FLOOR = 250;
const lines = css.split(/\r?\n/);

// A token theme.css declares again under `@supports (…)` (the inks, the editor padding) has TWO
// values: the table's default is the fallback, and every browser that passes the test draws the
// other. The column-zero scan below skips nested blocks on purpose (an override is not a
// default), so the modern value is collected here and printed beside the row.
const SUPPORTS = new Map();
for (let i = 0; i < lines.length; i++) {
  const m = /^@supports\s*\((.+)\)\s*\{\s*$/.exec(lines[i]);
  if (!m) continue;
  let depth = 1;
  for (let j = i + 1; j < lines.length && depth > 0; j++) {
    depth += (lines[j].match(/\{/g) ?? []).length - (lines[j].match(/\}/g) ?? []).length;
    const d = /^\s*(--aparte-[a-z0-9-]+)\s*:\s*(.+?);\s*$/.exec(lines[j]);
    if (d && !SUPPORTS.has(d[1])) SUPPORTS.set(d[1], { test: m[1], value: d[2] });
  }
}

// Every top-level block whose selector list opens with `:root` — the literal palette
// AND the derived layer split out of it. The dark block is correctly skipped: it holds
// overrides, not the token list. Reading only the first block is what dropped ten
// tokens off this page; see the header.
//
// One of these blocks is also the ANCHORED layer: its selector list ends
// `..., aparte-chat` (theme.css's own comment calls it "re-anchored, on purpose") and
// core re-declares every token inside it on `:root, :host, [data-aparte-theme],
// [data-aparte-host], [data-aparte-chat], aparte-chat` — so a `:root`-only override of one of THESE never
// reaches inside a chat (a local declaration always beats an inherited one). Its lines
// are captured separately so the reference can tell a reader which is which, the same
// way it already marks a token nothing reads.
const body = [];
const anchoredBody = [];
for (let i = 0; i < lines.length; i++) {
  // Column ZERO, and that word is the fix. The pattern used to allow leading
  // whitespace, so the `:root` nested inside `responsive.css`'s
  // `@media (prefers-reduced-motion: reduce)` was read as another declaration block —
  // and its six overrides were published as ordinary DEFAULTS. Every duration appeared
  // twice on the reference page, the second time claiming a default of `0.01ms`, under
  // a heading that had nothing to do with motion. A nested block is an override; the
  // dark theme's is skipped for exactly this reason, and this one slipped through only
  // because it happens to start with the same selector.
  if (!/^(?::where\()?:root\b/.test(lines[i])) continue;
  let j = i;
  while (j < lines.length && !lines[j].includes('{')) j++;
  const isAnchored = /\baparte-chat\b/.test(lines.slice(i, j + 1).join(' '));
  j++; // step past the opening `{`
  for (; j < lines.length && !/^\}/.test(lines[j]); j++) {
    body.push(lines[j]);
    if (isAnchored) anchoredBody.push(lines[j]);
  }
  i = j;
}

const TOKEN = /^\s*(--aparte-[\w-]+)\s*:\s*(.+?);\s*(?:\/\*\s*(.*?)\s*\*\/)?\s*$/;

/**
 * The anchored block's own token NAMES, comments blanked first. Two lines inside it
 * are prose that happens to look like a declaration — a note reading "`--aparte-primary`
 * everywhere, e.g. `--aparte-space-unit:3px`" and a mention of `--aparte-scroll-btn-shadow`
 * — and a naive per-line regex counts both, which is exactly the bug this audit's own
 * harness shipped with once (two false positives, 247 instead of 245). Comments are
 * full CSS comments here, possibly spanning several lines, so they are walked and
 * skipped as a block rather than matched line by line.
 */
function declaredTokenNames(bodyLines) {
  const names = new Set();
  for (let i = 0; i < bodyLines.length; i++) {
    if (/^\s*\/\*/.test(bodyLines[i])) {
      let end = i;
      while (end < bodyLines.length && !bodyLines[end].includes('*/')) end++;
      i = end;
      continue;
    }
    const tok = bodyLines[i].match(TOKEN);
    if (tok) names.add(tok[1]);
  }
  return names;
}
const ANCHORED = declaredTokenNames(anchoredBody);

/**
 * ## How a comment finds the variable it is about
 *
 * A comment introduces the declarations that FOLLOW it, up to the next comment. That
 * is not a convention this file invents — it is how `theme.css` is already written,
 * everywhere, and it is how anyone writes CSS. The generator used to read the
 * opposite ("a comment right after a token annotates that token") and the page paid
 * for it three ways, all measured before this was rewritten:
 *
 *   - seven notes landed on the variable ABOVE the one they described, so
 *     `--aparte-on-primary` published "Outline width for keyboard focus + drag-over
 *     indicators" and `--aparte-focus-outline-width` published the scrollbar's;
 *   - ten of thirty-five section headings were a sentence about a single variable
 *     ("Not a step of the radius scale: a pill is a shape, not a size."), which then
 *     went into the page's table of contents;
 *   - thirty-one MULTI-LINE comments — 125 lines, the prose that says why bubbles are
 *     opt-in and why the tool-call corner is declared here — matched neither pattern
 *     and were dropped without a trace.
 *
 * Deliberately NOT the alternative fix: a marker in the CSS (`@group`) telling the
 * generator which comments are headings. That is a convention every future
 * contributor has to know about a file that is otherwise plain CSS, and the one who
 * does not know it gets the silent failure back.
 *
 * So heading-or-note is decided by what the comment INTRODUCES, which the source
 * already says:
 *
 *   - exactly one declaration  → the comment is that variable's note;
 *   - none, or several         → it opens a section (first sentence as the heading,
 *                                the rest as the section's prose).
 *
 * A trailing comment on the declaration's own line still wins, since it can only mean
 * one thing. Nothing in core uses that form today (0 of 391) — it stays because it
 * costs a capture group and it is the other way people write a note.
 *
 * Known cost, stated rather than hidden: a comment that is a group LABEL over a
 * single declaration ("Typography", over `--aparte-font-family`) becomes that
 * variable's note and the variable stays in the preceding section. Two of 391 land
 * that way. Both read correctly — a heading demoted to a label is not a false
 * statement, which is what all three old failures were.
 */

/** One comment and the declarations it introduces — the unit the source is written in. */
const entries = [];
let entry = { comment: '', tokens: [] };
entries.push(entry);
let total = 0;

for (let i = 0; i < body.length; i++) {
  const line = body[i];
  const tok = line.match(TOKEN);
  if (tok && BETWEEN_SHEETS.has(tok[1])) continue;
  if (tok) {
    entry.tokens.push({ name: tok[1], value: tok[2].trim(), note: (tok[3] || '').trim() });
    total++;
    continue;
  }
  if (!/^\s*\/\*/.test(line)) continue;
  // Single- or multi-line: walk to the closing `*/` and flatten it to one string.
  let end = i;
  while (end < body.length && !body[end].includes('*/')) end++;
  const text = body
    .slice(i, end + 1)
    .map((l) => l.trim().replace(/^\/\*+/, '').replace(/\*+\/\s*$/, '').replace(/^\*+ ?/, '').trim())
    .filter(Boolean)
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();
  i = end;
  entry = { comment: text, tokens: [] };
  entries.push(entry);
}

/**
 * A comment that opens a group names it and then explains it, so the name is the head of
 * the comment — the first SENTENCE if that reads as a name, the first CLAUSE otherwise,
 * the whole comment when it has no punctuation at all ("Base Colors").
 *
 * The order matters and both attempts shipped before it was right. Clause-first cut
 * "Display primitives — sizes. Literal like every other control size…" at the dash,
 * which is an apposition and not a boundary: the page got a section called "Display
 * primitives" that swallowed the sibling group of the same name, and a paragraph
 * starting "sizes." Sentence-first keeps the name whole and falls back to the clause
 * exactly where the sentence is too long to be a heading — which is the case `Icons —
 * one knob, inherited: a container declares it, every glyph below follows.` needs.
 *
 * A candidate is kept only if it reads as a name, and each bound earns its keep on the
 * corpus rather than in the abstract:
 *   - it has to be capitalised, because a name is: "rem, so the reader's browser font
 *     size is honoured; times the scale, …" opens with a unit, not with a heading;
 *   - under 4 characters it is a word the sentence happened to start with;
 *   - over 72 it is a sentence ("Breathing room UNDER the composer, so it does not sit
 *     flush against the bottom edge of a full-height chat.").
 * With no name the comment stays prose and the open section stays open — the safe
 * direction: a paragraph in the body says the same thing as a paragraph under a
 * heading, where a sentence in the sidebar says the page is generated badly.
 */
const SENTENCE = /^(.*?[.!?])(?:\s|$)/;
const CLAUSE = /^(.*?)(?:[:;]|\s—)(?:\s|$)/;
const TITLE_MIN = 4;
const TITLE_MAX = 72;
const readsAsName = (s) => /^[A-Z]/.test(s) && s.length >= TITLE_MIN && s.length <= TITLE_MAX;

function nameOf(comment) {
  const sentence = (comment.match(SENTENCE)?.[1] ?? '').replace(/[.!?]+$/, '').trim();
  if (readsAsName(sentence)) return sentence;
  const clause = (comment.match(CLAUSE)?.[1] ?? '').trim();
  if (readsAsName(clause)) return clause;
  return readsAsName(comment) ? comment : '';
}

/** @type {{title: string, prose: string, tokens: {name: string, value: string, note: string}[]}[]} */
const groups = [];
let current = { title: 'General', prose: '', tokens: [] };
groups.push(current);
/** Sections by heading, so a heading repeated across the two blocks reopens one. */
const byTitle = new Map([[current.title, current]]);

for (const e of entries) {
  const name = e.comment ? nameOf(e.comment) : '';
  // A name already used as a section is a section, whatever it introduces this time.
  // The two `:root` blocks split several groups down the middle — `/* Viewport */`
  // labels an empty run in the literal block and a single declaration in the derived
  // one — and reading that second occurrence as a note left the section with no rows,
  // so the render skipped it and took its paragraph with it.
  if (e.comment && e.tokens.length === 1 && !byTitle.has(name)) {
    e.tokens[0].note ||= e.comment;
    current.tokens.push(e.tokens[0]);
    continue;
  }
  if (e.comment) {
    const title = name;
    // Cutting at a clause leaves the remainder mid-sentence ("Icons" / "one knob,
    // inherited: …"), so it opens in lower case. One character makes it a sentence
    // again; a fragment that opens with code (`--aparte-x`, a backticked name) is left
    // exactly as written.
    const prose = (title ? e.comment.slice(title.length).replace(/^[\s.!?:;—]+/, '').trim() : e.comment)
      .replace(/^[a-z]/, (c) => c.toUpperCase());
    if (!title) {
      // Prose, not a name. It annotates the run that follows it, inside whatever
      // section is open — promoting it would put a paragraph in the sidebar.
      current.prose = [current.prose, prose].filter(Boolean).join(' ');
    } else if (byTitle.has(title)) {
      // A heading seen before: the two `:root` blocks repeat the same group comments,
      // because the derived half was split out of the literal one group by group. So
      // "Messages" must REJOIN the Messages section rather than open a second one —
      // the page then reads exactly as it did when the palette was a single block.
      current = byTitle.get(title);
      if (prose && !current.prose.includes(prose)) current.prose = [current.prose, prose].filter(Boolean).join(' ');
    } else {
      current = { title, prose, tokens: [] };
      byTitle.set(title, current);
      groups.push(current);
    }
  }
  current.tokens.push(...e.tokens);
}

// ── Pass 2: what the component styles actually read ─────────────────────────

function* walk(dir) {
  for (const name of readdirSync(dir)) {
    // A skin sets the names below; what it reads of its own (`--aparte-skin-…`) is not one of them.
    if (name === 'node_modules' || name === 'dist' || name === '__tests__' || name === 'skins') continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) yield* walk(p);
    else if (/\.(css|ts)$/.test(p)) yield p;
  }
}

/**
 * `var(--x, default)` where the default may itself contain parens and commas —
 * `color-mix(in srgb, var(--aparte-primary, #3b82f6) 12%, transparent)` is real.
 * A regex cannot split that; this walks to the matching `)` and takes the first
 * TOP-LEVEL comma as the separator.
 */
function readsIn(text) {
  const out = [];
  for (let i = text.indexOf('var('); i !== -1; i = text.indexOf('var(', i + 1)) {
    let depth = 1;
    let comma = -1;
    let j = i + 4;
    for (; j < text.length && depth > 0; j++) {
      const c = text[j];
      if (c === '(') depth++;
      else if (c === ')') depth--;
      else if (c === ',' && depth === 1 && comma === -1) comma = j;
    }
    if (depth !== 0) continue;
    const end = j - 1;
    const name = text.slice(i + 4, comma === -1 ? end : comma).trim();
    if (!/^--aparte-[\w-]+$/.test(name)) continue;
    // A private name inside is how a sheet says it in one place: the default is what is behind it.
    const fallback = comma === -1 ? '' : text.slice(comma + 1, end).trim();
    out.push({ name, fallback: /^var\(--_[\w-]+,\s*([^]+)\)$/.exec(fallback)?.[1] ?? fallback });
  }
  return out;
}

/** @type {Map<string, {fallbacks: Set<string>, files: Set<string>}>} */
const reads = new Map();
/** Tokens core writes at runtime — an internal channel, not a public knob. */
const runtimeManaged = new Set();

// Core, then the kit once it is in the tree: each file is named from its own `src`.
for (const [src, file] of [CORE_SRC, KIT_SRC].filter(existsSync).flatMap((dir) => [...walk(dir)].map((path) => [dir, path]))) {
  const text = readFileSync(file, 'utf8');
  const rel = relative(src, file).split('\\').join('/');
  for (const m of text.matchAll(/setProperty\(\s*['"](--aparte-[\w-]+)['"]/g)) runtimeManaged.add(m[1]);
  for (const { name, fallback } of readsIn(text)) {
    if (!reads.has(name)) reads.set(name, { fallbacks: new Set(), files: new Set() });
    const entry = reads.get(name);
    if (fallback) entry.fallbacks.add(fallback);
    entry.files.add(rel);
  }
}

const declaredNames = new Set(groups.flatMap((g) => g.tokens.map((t) => t.name)));
if (declaredNames.size < DECLARED_FLOOR) {
  console.error(`[gen-css-vars] only ${declaredNames.size} declared tokens found across ` +
    `${CSS_SHEETS.length} sheet(s), floor is ${DECLARED_FLOOR}. The corpus shrank — a sheet` +
    ' moved or was renamed, and the page would publish short.');
  process.exit(1);
}

/**
 * Read with a built-in default, never declared in `:root` — the missing half.
 *
 * Core only, and deliberately so. `scripts/frozen-surface.mjs` freezes the union of the
 * same two passes, so a plugin's `var(--aparte-plugin-thing, …)` added here would enter
 * the frozen token surface and a plugin's INTERNAL variable would become a name core
 * cannot rename. The plugin sweep below therefore feeds `unread` and nothing else.
 */
const componentTokens = [...reads.keys()]
  .filter((n) => !declaredNames.has(n) && !runtimeManaged.has(n) && !BETWEEN_SHEETS.has(n))
  .sort()
  .map((n) => ({ name: n, ...reads.get(n) }));

/**
 * Declared in `:root`, read by nothing aparté ships — the reverse defect.
 *
 * "Nothing aparté ships" is core AND the plugins, because the marker is a claim about
 * the whole library and it was being made from core alone. Three tokens carried it while
 * `@aparte/plugin-artifacts` read all three (`--aparte-accent`, `--aparte-error-bg`,
 * `--aparte-font-weight-bold`): the page told a reader that setting them changes nothing,
 * and the card they style changed.
 */
const pluginReads = new Set();
for (const dir of pluginSourceDirs()) {
  for (const file of walk(dir)) {
    for (const { name } of readsIn(readFileSync(file, 'utf8'))) pluginReads.add(name);
  }
}
const unread = new Set([...declaredNames].filter((n) => !reads.has(n) && !pluginReads.has(n)));

/**
 * `|` ends a table cell, and `<` opens an HTML tag in Markdown — the prose now
 * reaching this page really does contain one (`the panel's CSS used to be a <style>
 * block`), and it would render as an empty element rather than as the sentence.
 */
const esc = (s) => s.replace(/\|/g, '\\|').replace(/</g, '&lt;');

let md = `---
title: CSS variables
description: The complete, generated reference of every --aparte-* theme variable.
sidebar:
  order: ${referenceOrder("css-variables.md")}
---

<!-- AUTO-GENERATED from packages/core/src/styles/ (every sheet src/index.ts imports) by apps/docs/scripts/gen-css-vars.mjs — do not edit by hand. Run \`pnpm --filter @aparte-workspace/docs gen:css-vars\` to refresh. -->

Every \`--aparte-*\` variable aparté declares or reads — **${total + componentTokens.length}**
in total: ${total - ANCHORED.size} declared once on \`:root\`, ${ANCHORED.size} declared on the
**anchored layer** (\`:root, :host, [data-aparte-theme], [data-aparte-host], [data-aparte-chat], aparte-chat\`) and
${componentTokens.length} read by a component with a built-in default. A row marked
**anchored** must be overridden on \`aparte-chat\` or a theme boundary, not on \`:root\` — see
[Theming](/guides/theming/). Both halves are swept from the source on every build.

A row marked **palette only** is declared but read by nothing in aparté: it is there
for your own CSS to reference (\`--aparte-bg\` is the page background *your app*
paints — core deliberately leaves the chat transparent), or it is a step of a scale
nothing happens to use yet. Setting one changes nothing on its own.

${SINCE_LEGEND}
`;

// A section with prose and no rows still renders. Seven comments in `theme.css` label a
// REGION rather than the run under them — the lists grew and pushed the label up, so
// `/* Select. Its dropdown shadow used to live as a fallback inside select.css … */`
// now sits 46 lines above `--aparte-select-shadow`. That is source drift and it belongs
// to a stylesheet lot, not to this one; what this file must not do is answer it by
// dropping the paragraph, which is the failure its own header is about. An empty
// section with nothing to say is still skipped.
for (const g of groups) {
  if (!g.tokens.length && !g.prose) continue;
  md += `\n## ${esc(g.title)}\n\n`;
  if (g.prose) md += `${esc(g.prose)}\n\n`;
  if (!g.tokens.length) continue;
  md += `| Variable | Default | Notes |\n| --- | --- | --- |\n`;
  for (const t of g.tokens) {
    const markers = [];
    if (unread.has(t.name)) markers.push('**palette only**');
    if (ANCHORED.has(t.name)) markers.push('**anchored**');
    const modern = SUPPORTS.get(t.name);
    if (modern) markers.push(`the fallback: under \`@supports (${modern.test})\` it is \`${modern.value}\``);
    const note = [t.note, ...markers].filter(Boolean).join(' — ');
    md += `| \`${esc(t.name)}\`${sinceBadge(`/tokens/${t.name}`)} | \`${esc(t.value)}\` | ${esc(note)} |\n`;
  }
}

if (componentTokens.length) {
  md += `
## Component tokens

Read by a component with a built-in default rather than declared in \`:root\`. Custom
properties inherit, so you set them exactly like the others — on \`:root\`, on a theme
class, or on one \`<aparte-chat>\` to scope them to that chat. The default is what
applies when you do not.

| Variable | Default | Read by |
| --- | --- | --- |
`;
  for (const t of componentTokens) {
    const def = [...t.fallbacks][0] ?? '';
    md += `| \`${esc(t.name)}\`${sinceBadge(`/tokens/${t.name}`)} | ${def ? `\`${esc(def)}\`` : '—'} | ${esc([...t.files].sort().join(', '))} |\n`;
  }
}

// A generator that silently drops its input is worse than no generator: the page
// still looks complete. Splitting the palette into two `:root` blocks cost this page
// ten tokens and NOTHING went red — `check:doc-links` only asks whether links
// resolve, and the one trace was a link count falling from 2818 to 2812, a number
// nobody reads. So the parse now has to account for every token in the stylesheet,
// and it fails here rather than shipping a reference with holes in it. Written as a
// set difference on purpose: it catches the next cause too — a third block, a renamed
// selector, a regex that stops matching — not just the one that happened.
const declaredInCss = new Set(
  [...css.matchAll(/^\s+(--aparte-[\w-]+)\s*:/gm)].map((m) => m[1]),
);
// A token a component sets at runtime is excluded from the page on purpose (see
// `runtimeManaged`), so its absence is not a hole in the parse. One can be BOTH: a
// recipe's input declared with a default in its own block (`.aparte-progress {
// --aparte-progress-value: 0 }`) and written by the element that wears the recipe
// (`<aparte-context>` sets the ratio). That is the recipe working as designed, and
// the first time it happened this check read it as a missing token.
const undocumented = [...declaredInCss].filter((name) => !runtimeManaged.has(name) && !BETWEEN_SHEETS.has(name) && !md.includes(`\`${name}\``));
if (undocumented.length) {
  console.error(
    `\n[gen-css-vars] ${undocumented.length} token(s) declared in aparte.css but absent`
    + ' from the page this script generates:\n'
    + undocumented.map((n) => `  ${n}`).join('\n')
    + '\n\nThe parse missed them — check that every `:root`-anchored block is being read'
    + '\n(the palette is split: literals in one block, the derived layer in another).\n',
  );
  process.exit(1);
}

// The same assertion for the other half of the input. The token check above would have
// stayed green through the bug this parse was rewritten to fix: every variable was on
// the page, while thirty-one multi-line comments — 125 lines of the reasoning that makes
// the reference worth reading — matched no pattern and were dropped in silence.
//
// Only comments long enough to be prose are checked, and on their last 40 characters,
// which is the part that survives a title/prose split. A short label ("Text", "Motion")
// is exempt for a stated reason rather than by oversight: its text is a substring of
// half the page, so asserting it would pass whether or not it was placed.
const PROSE = 40;
const lost = entries
  // Trailing sentence punctuation is dropped when a comment becomes a heading, so the
  // comparison drops it too — the first version of this check reported two headings as
  // lost for the sake of a full stop.
  .map((e) => e.comment.replace(/[.!?]+$/, ''))
  .filter((c) => c.length > PROSE && !md.includes(esc(c.slice(-PROSE))));
if (lost.length) {
  console.error(
    `\n[gen-css-vars] ${lost.length} comment(s) in a \`:root\` block reach no reader:\n`
    + lost.map((c) => `  ${c.slice(0, 90)}…`).join('\n')
    + '\n\nA comment introduces the declarations that follow it. One that introduces none'
    + '\nopens a section with no rows, and a section with neither rows nor prose is'
    + '\nskipped — so check where the comment sits relative to what it describes.\n',
  );
  process.exit(1);
}

/*
 * The same tokens as DATA, for the catalogue: gen-css-classes lists a kit family's own
 * variables on its page from this file, so a default and its note are written once.
 */
const API = resolve(here, '../src/generated/api');
mkdirSync(API, { recursive: true });
writeIfChanged(
  join(API, 'css-vars.json'),
  `${JSON.stringify(
    [
      ...groups.flatMap((g) => g.tokens.map((t) => ({ name: t.name, default: t.value, note: t.note }))),
      ...componentTokens.map((t) => ({ name: t.name, default: [...t.fallbacks][0] ?? '', note: '' })),
    ],
    null,
    2,
  )}\n`,
);

const wrote = writeIfChanged(OUT, md);
console.log(
  `[gen-css-vars] ${wroteOrNot(wrote)} ${total + componentTokens.length} variables → ${OUT}`
  + ` (${total} declared, ${componentTokens.length} component-read, ${unread.size} declared-but-unread)`,
);
