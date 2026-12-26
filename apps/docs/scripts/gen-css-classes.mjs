/*
 * Generates the "CSS classes" reference from the stylesheets themselves.
 *
 * WHY THIS PAGE EXISTS. "Restyle everything" is the library's headline, and the layer that
 * delivers it — ready-made classes for a button, a field, a tag, an icon, an alert, a card
 * — was named on no page at all. Measured before writing a line: 316 classes across the 37
 * sheets, 32 of them appearing anywhere under `apps/docs`, and of the six recipe families
 * exactly four classes were mentioned as classes rather than as a substring of a variable
 * name. A reader could learn that `--aparte-kbd-bg` exists and never learn `.aparte-kbd`
 * did.
 *
 * WHY GENERATED. The prose already exists, in the sheets, next to the rules it describes —
 * each family's header explains what it is for and several carry an example. That is the
 * repo's rule applied where it had not been: what is enumerable is generated, what is
 * explanatory is prose, and the prose lives where its author is already writing.
 *
 * Hand-writing it would have made a second copy of every explanation, one file away from
 * the CSS, and the sheets have already proved they cannot survive that: splitting
 * `aparte.css` left ten families holding the NEXT one's header, and nobody noticed for a
 * release, because nothing read them.
 *
 * WHAT IS NOT HERE. Classes core writes for its own components — the bubble, the composer,
 * the segments — are listed but not explained: their explanation is the element's page,
 * where the JSDoc already is. This page is about what YOU can wear.
 *
 * Output (git-ignored, always regenerated):
 *   src/content/docs/reference/classes.mdx   — the exhaustive index
 *   src/content/docs/kit/<family>.mdx        — one page per family, preview first
 *   src/generated/class-previews.ts
 */
import { readFileSync, mkdirSync, readdirSync, rmSync, existsSync } from 'node:fs';
import { referenceOrder } from './reference-order.mjs';
import { writeIfChanged, wroteOrNot } from './write-if-changed.mjs';
import { dirname, resolve, relative, join, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { coreStylesheets } from '../../../scripts/core-stylesheets.mjs';
import { mdxSafe } from './mdx-safe.mjs';
import { readCatalogue } from './lib/catalogue.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const OUT = resolve(here, '../src/content/docs/reference/classes.mdx');
const GENERATED = resolve(here, '../src/generated');

/**
 * A floor, not decoration. This page's whole value is that it is complete; a matcher that
 * stops matching would publish a shorter guarantee with nothing to say so.
 */
const CLASS_FLOOR = 250;

/**
 * The three groups, and the rule that puts a sheet in one.
 *
 * Not derived from the directory, deliberately: `button.css` and `field.css` sit at the
 * top level beside `theme.css`, which is a token file and belongs in neither. The path
 * decides membership, this decides meaning.
 */
const GROUPS = [
    {
        id: 'controls',
        title: 'Controls',
        lead: 'Things a person operates. Each is one base class plus modifiers that compose — an intent says what the control means, a fill says how loudly to say it, and the two axes do not know about each other.',
        match: (rel) => rel === 'styles/button.css' || rel === 'styles/field.css',
    },
    {
        id: 'display',
        title: 'Display',
        lead: '',
        introFrom: 'display/badge.css',
        match: (rel) => rel.startsWith('display/'),
    },
    {
        id: 'surfaces',
        title: 'Surfaces',
        lead: '',
        introFrom: 'surface/tabs.css',
        match: (rel) => rel.startsWith('surface/'),
    },
    {
        id: 'shell',
        title: 'Shell',
        lead: '',
        introFrom: 'shell/sidebar.css',
        match: (rel) => rel.startsWith('shell/'),
    },
];

/** A block comment, normalised: no `/*`, no `*`, no rule lines, no common indent. */
function normalise(body) {
    const raw = body
        .split('\n')
        .map((line) => line.replace(/^\s*\*\s?/, ''))
        .filter((line) => !/^[\s=]+$/.test(line) || line.trim() === '');
    const indents = raw.filter((l) => l.trim()).map((l) => (l.match(/^ */) ?? [''])[0].length);
    const base = indents.length ? Math.min(...indents) : 0;
    return raw.map((line) => line.slice(base));
}

/**
 * A FAMILY is a banner, not a file.
 *
 * Reading one header per sheet was wrong on the file that proves the rule: `badge.css`
 * opens with the whole Display group's introduction — including an example that shows a
 * badge, a progress bar and an alert together — and carries its own
 * `aparte-badge — small count or status pill` banner further down. One header per file
 * would publish the group's intro under the heading "Badge" and lose the badge's own.
 *
 * So every block comment is read, and its first line says what it is: `aparté — …` opens a
 * group, `aparte-x — …` opens the family `x`. Both conventions were already in the sheets;
 * neither was added for this.
 */
function bannersIn(src) {
    const out = [];
    for (const match of src.matchAll(/\/\*([\s\S]*?)\*\//g)) {
        const lines = normalise(match[1]);
        const headline = lines.find((l) => l.trim()) ?? '';
        const named = headline.match(/^aparte-([a-z0-9-]+)\s*[—-]/);
        const isLead = /^aparté[\s—]/.test(headline);
        if (!named && !isLead) continue;
        out.push({ ...split(lines), kind: isLead ? 'lead' : 'family' });
    }
    return out;
}

/**
 * Prose and example, split apart.
 *
 * An indented line carrying a tag is markup the author wrote to be read as markup — it is
 * how every one of these headers already shows its usage. Everything else is prose.
 */
function split(lines) {
    const prose = [];
    const example = [];
    let inExample = false;
    for (const line of lines) {
        const indented = /^\s{2,}\S/.test(line);
        /*
         * An indented line OPENS an example when it carries a tag, and every indented line
         * after it CONTINUES that example until the indentation stops. Requiring a tag on
         * every line dropped the closing `</div>`s — `<[a-z]` does not match `</` — so the
         * Display group's example reached the page as unclosed markup, and the browser
         * nested the alert inside the progress bar, where it rendered four pixels tall.
         */
        // `{icon:name}` opens an example exactly as a tag does. Without this the icon
        // family's own example — a bare glyph, which has no wrapper by nature — stopped
        // being recognised the moment it named its glyph instead of drawing one, and the
        // page silently lost a preview.
        if (indented && (inExample || /<[a-z]/i.test(line) || /\{icon:/.test(line))) {
            inExample = true;
            example.push(line.replace(/^\s{2,4}/, ''));
            continue;
        }
        if (!line.trim()) inExample = false;
        /*
         * Blank lines go through, INCLUDING after an example. This used to read
         * `if (!example.length || line.trim())`, which dropped every blank line once an
         * example had been seen — so each paragraph after the example fused into the one
         * before it, and the two families with the richest banners, Button and Field, read
         * as the two longest walls of text on the page (99 and 168 words from four
         * paragraphs). The pile-up that guard was aimed at is already handled: the
         * `
{3,}` collapse below turns the gap the extracted example leaves into one
         * blank line, and `.trim()` removes it at either end.
         */
        prose.push(line);
    }
    /*
     * The headline is its own paragraph. A banner writes it on the first line and the
     * explanation on the second, with no blank line between — which is one paragraph in
     * Markdown, so "aparte-avatar — sizes, shape, image + initials fallback" ran straight
     * into the sentence after it.
     */
    const text = prose.join('\n').replace(/\n{3,}/g, '\n\n').trim();
    const [headline, ...rest] = text.split('\n');
    const body = rest.join('\n');
    return {
        prose: body.trim() && !body.startsWith('\n') ? `${headline}\n\n${body.trim()}` : text,
        example: example.join('\n').trim(),
    };
}

/*
 * ONE FAMILY PER SHEET, which is what the split achieved and therefore the only grouping
 * that needs no inference. Two earlier attempts tried to derive families from banner
 * positions and both produced a page that was wrong in a different place: the first read
 * one header per file and published the Display group's intro under the heading "Badge";
 * the second read every `aparté — …` as a group intro and dropped Button, Field, Icon and
 * Thumbnail off the page. The files are one family each; the generator says so.
 *
 * A sheet's prose is its own `aparte-x — …` banner when it has one, and its leading
 * `aparté — …` header otherwise. `badge.css` is the sheet that needs both: its leading
 * header introduces the whole Display group and its inner banner describes the badge.
 */
const sheets = coreStylesheets().map((path) => {
    const src = readFileSync(path, 'utf8');
    const rel = path.split(sep).slice(-2).join('/');
    const banners = bannersIn(src);
    const own = banners.find((b) => b.kind === 'family') ?? banners.find((b) => b.kind === 'lead');
    return {
        rel,
        path: relative(fileURLToPath(new URL('../../../', import.meta.url)), path).split(sep).join('/'),
        id: rel.split('/').pop().replace(/\.css$/, ''),
        lead: banners.find((b) => b.kind === 'lead') ?? null,
        prose: own?.prose ?? '',
        example: own?.example ?? '',
        // RULES ONLY. This matched the whole source, comments included, so a class merely
        // NAMED in prose was attributed to the sheet that mentioned it: `surface/tabs.css`
        // discusses `.aparte-popover`, `.aparte-tooltip` and `.aparte-btn--ghost` in two
        // sentences, and the Tabs family on the reference page listed all three as if it
        // defined them. Stripping block comments first makes each family's list what the
        // sheet actually styles.
        classes: [...new Set([...src.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/\.(aparte-[a-zA-Z0-9_-]+)/g)].map((m) => m[1]))].sort(),
        documented: Boolean(own),
    };
});

const total = new Set(sheets.flatMap((s) => s.classes)).size;
if (total < CLASS_FLOOR) {
    console.error(
        `[gen-css-classes] only ${total} classes found across ${sheets.length} sheet(s), floor is ${CLASS_FLOOR}. ` +
            'The matcher broke or the corpus moved — either way this page would publish a fraction of the surface.',
    );
    process.exit(1);
}

/*
 * And every group has to MATCH something.
 *
 * The class floor counts CLASSES, and it stayed green right through the defect that made
 * this second floor necessary. `rel` was built by splitting each path on a hardcoded
 * backslash, so on any POSIX machine nothing split, every `match` returned false, and all
 * 37 sheets fell into the ungrouped tail — carrying all 323 classes with them. The floor
 * saw its number and said nothing. CI is ubuntu-latest and the docs `build` runs `gen`
 * first, so every Linux build published the page with its three groups empty and their
 * intros gone, while the copy committed from Windows looked correct.
 *
 * The lesson is the one the class floor already half-learned: assert what a matcher
 * MATCHED, not only what it found.
 */
const unmatched = GROUPS.filter((group) => !sheets.some((sheet) => group.match(sheet.rel)));
if (unmatched.length) {
    console.error(
        `[gen-css-classes] ${unmatched.length} of ${GROUPS.length} group(s) matched no sheet: `
            + `${unmatched.map((g) => g.title).join(', ')}. Each group owns sheets that exist on disk, `
            + 'so a group matching nothing is a broken matcher, not an empty group.',
    );
    process.exit(1);
}

/** `aparte-tag` → `Tag`. The family IS its base class; no map to keep. */
/** One alias, because `btn` is the only class whose name is not the word. */
const ALIASES = { btn: 'Button' };
const familyName = (id) => ALIASES[id] ??
    id
        .replace(/^aparte-/, '')
        .replace(/(^|-)([a-z])/g, (_m, sep, c) => (sep ? ' ' : '') + c.toUpperCase());

const previews = [];
let md = `---
title: CSS classes
description: Every ready-made class aparté ships — buttons, fields, tags, icons, alerts and the rest — generated from the stylesheets that define them.
sidebar:
  order: ${referenceOrder("classes.mdx")}
---

import ClassPreview from '../../../components/ClassPreview.astro';

Core is **light DOM**: it writes ordinary classes onto ordinary elements, and so can you.
The classes below are the ones aparté styles for its own use *and leaves available* — put
\`aparte-btn\` on a button of yours and it looks like the send button, with no component to
mount and no framework involved.

Your own class stays on the element for events and for targeting. It just stops carrying
the look.

Everything here is themed by the [CSS variables](/reference/css-variables/); the recipes
read those tokens, so a rebrand reaches your buttons and aparté's at the same time.
`;

for (const group of GROUPS) {
    const members = sheets.filter((s) => group.match(s.rel) && s.classes.length);
    if (!members.length) continue;

    /*
     * A group's intro is a family's header when that header describes the whole group
     * rather than one family — which is what `display/badge.css` and `surface/tabs.css`
     * carry, because the original single stylesheet had one banner per SECTION and the
     * split handed it to whichever family came first. Using it here is not a workaround:
     * it is the intro, written by the author, in the file the split happened to leave it.
     *
     * Told apart by a convention the sheets already follow rather than a marker added for
     * this: `aparté — …` opens a group, `aparte-tag — …` opens one family. Matching
     * loosely on "apart" picked the avatar's header as the Display intro and then
     * suppressed the avatar's own description as a duplicate of it.
     */
    const intro = group.introFrom ? members.find((m) => m.rel === group.introFrom)?.lead : null;
    md += `\n## ${group.title}\n\n${mdxSafe(group.lead || intro?.prose || '')}\n`;
    if (intro?.example) {
        previews.push({ slug: `${group.id}-overview`, name: group.title, markup: intro.example });
        md += `\n<ClassPreview slug="${group.id}-overview" />\n\n\`\`\`html\n${intro.example}\n\`\`\`\n`;
    }

    for (const family of members) {
        md += `\n### ${familyName(family.id)}\n\n`;
        // The group's own intro is not repeated as a family description.
        const prose = family.prose === intro?.prose ? '' : family.prose;
        if (prose) md += `${mdxSafe(prose)}\n\n`;
        if (family.example && family.example !== intro?.example) {
            previews.push({ slug: family.id, name: familyName(family.id), markup: family.example });
            md += `<ClassPreview slug="${family.id}" />\n\n`;
            md += `\`\`\`html\n${family.example}\n\`\`\`\n\n`;
        }
        md += `${family.classes.map((c) => `\`.${c}\``).join(' · ')}\n`;
    }

    /*
     * A family with no header of its own has nothing to say for itself, and this page would
     * publish its class list under a bare heading. Naming them is the point: the layer's
     * promise is that a reader can wear any of it, and a class with no explanation is one
     * they cannot use with any confidence.
     */
    const bare = members.filter((m) => !m.documented).map((m) => m.rel);
    if (bare.length) {
        md += `\n:::caution[Undocumented]\nThese sheets carry no header, so the families above list their classes without saying what they are for: ${bare
            .map((rel) => `\`${rel}\``)
            .join(', ')}. Their explanation belongs in the stylesheet, beside the rules.\n:::\n`;
    }
}

/*
 * The rest, listed and not explained. A class core writes for its own bubble is documented
 * by that element's page, and repeating it here would create the second copy this file
 * exists to avoid. What the reader needs from this section is only: it exists, core writes
 * it, and here is where its rules live.
 */
const own = sheets.filter((s) => !GROUPS.some((g) => g.match(s.rel)) && s.classes.length);
md += `
## What core writes for itself

These are on the elements aparté renders. They are listed so that nothing it emits is a
surprise in your inspector, and so a theme can target one — but what each region *is* is
explained on its element's page, not here.

| Sheet | Classes |
| --- | --- |
`;
for (const sheet of own) {
    md += `| \`${sheet.rel}\` | ${sheet.classes.map((c) => `\`.${c}\``).join(' ')} |\n`;
}

md += `
{/* Generated from the sheets of packages/core and packages/plugins/kit by apps/docs/scripts/gen-css-classes.mjs — edit the stylesheet's header comment, not this file. */}
`;

/*
 * THE KIT SECTION — one page per family, the preview first.
 *
 * The reference above is exhaustive and reads as an index: every class, code before
 * picture, under "Reference". The maintainer's verdict on it (2026-08-29) was "compact,
 * hard to read, and there is no page where the UI library is easily visible" — the same
 * signal as issue #31, where the first consumer rebuilt controls the kit already had.
 * shadcn, Radix and Mantine all do the opposite: a top-level section, one page per
 * family, the live example above the code.
 *
 * Same parse, same previews, a second output:
 * `kit/<family>.mdx` is one family with its preview, its markup folded under it, its
 * prose and its classes. The reference page stays the exhaustive index. Nothing is
 * written twice by hand — a banner edited in a sheet lands on all three pages.
 */
const KIT_DIR = resolve(here, '../src/content/docs/kit');
const yaml = (s) => `'${String(s).replace(/'/g, "''")}'`;
/**
 * A banner opens with its own name — `aparté — the button.`, `aparte-tag — small count
 * or status pill` — which is the convention the parser keys on and not a sentence a
 * page should start with under a heading that already says "Button". Dropped here, and
 * the first letter promoted, so the prose reads as prose.
 */
const headlineFree = (text) =>
    String(text ?? '')
        .replace(/^apart(?:é|e-[a-z0-9-]+)\s*[—-]\s*/i, '')
        .replace(/^[a-z]/, (c) => c.toUpperCase());
const firstSentence = (text) => {
    // The first PARAGRAPH, then its first sentence. A banner's headline is a paragraph of
    // its own and usually has no full stop, so flattening the whole text first ran it into
    // the next sentence: the kit index read "Small count or status pill Two axes like the
    // button's…", and since the description is also the lede under a page's title, the
    // family pages opened on the same run-on line.
    const para = String(text ?? '').trim().split(/\n\s*\n/)[0] ?? '';
    const flat = para.replace(/\s+/g, ' ').trim();
    const cut = flat.match(/^(.{20,200}?[.!?])(\s|$)/);
    return (cut ? cut[1] : flat.slice(0, 160)).trim();
};
const kitPages = [];
/*
 * A family a catalogue page claims is documented THERE: it gets no page here, the index links to
 * the catalogue page, and src/data/redirects.mjs sends /kit/<family>/ on. Every family still gets
 * its piece — the class list a catalogue page imports — claimed yet or not.
 */
const KIT_MARKER = 'apps/docs/scripts/gen-css-classes.mjs';
const claimedBy = new Map(readCatalogue().flatMap((e) => e.claims.classes.map((id) => [id, e.slug])));
const KIT_PIECES = join(GENERATED, 'api', 'kit');
const kitPieces = new Map();
const classList = (classes) => classes.map((c) => '`.' + c + '`').join(' · ');
/*
 * A family's OWN variables — the ones named after its classes (`--aparte-btn-*` for
 * `.aparte-btn`) — with their default and note, read from what gen-css-vars wrote. It runs
 * first in `pnpm gen`; without its file, the table is simply not there.
 */
const CSS_VARS = join(GENERATED, 'api', 'css-vars.json');
const cssVars = existsSync(CSS_VARS) ? JSON.parse(readFileSync(CSS_VARS, 'utf8')) : [];
const cell = (s) => String(s).replace(/\|/g, '\\|');
const basesOf = (classes) => classes.filter((c) => !c.includes('__') && !c.includes('--'));
const varsPiece = (bases) => {
    const own = cssVars.filter((t) => bases.some((b) => t.name.startsWith(`--${b}-`)));
    if (!own.length) return 'It reads only the theme\'s shared tokens, listed on the [CSS variables](/reference/css-variables/) reference.\n';
    // A Note column only when one of them has a note: most of a family's tokens have none.
    const notes = own.some((t) => t.note);
    let md = notes ? '| Variable | Default | Note |\n| --- | --- | --- |\n' : '| Variable | Default |\n| --- | --- |\n';
    for (const t of own) {
        const def = t.default ? `\`${cell(t.default)}\`` : '—';
        md += notes ? `| \`${cell(t.name)}\` | ${def} | ${cell(mdxSafe(firstSentence(t.note)))} |\n` : `| \`${cell(t.name)}\` | ${def} |\n`;
    }
    return md;
};
/** What the index lists: one line per family, grouped as the sidebar groups them. */
const kitIndex = [];
/** The same families as DATA, for the catalogue's hand-written pages (written below). */
const kitData = [];
let kitOrder = 0;
// No gallery page — one page per family IS the section. A gallery of every preview on
// one page was built and rejected by the maintainer ("galerie, c'est pas ça").
for (const group of GROUPS) {
    const members = sheets.filter((s) => group.match(s.rel) && s.classes.length);
    if (!members.length) continue;
    const intro = group.introFrom ? members.find((m) => m.rel === group.introFrom)?.lead : null;

    for (const family of members) {
        const prose = family.prose === intro?.prose ? '' : headlineFree(family.prose);
        const example = family.example && family.example !== intro?.example ? family.example : '';
        if (!prose && !example) continue;
        kitOrder += 1;
        const name = familyName(family.id);

        let page = `---
title: ${yaml(name)}
description: ${yaml(firstSentence(prose) || `The ${name} classes of the aparté UI kit, with their markup.`)}
sidebar:
  order: ${kitOrder}
---

import ClassPreview from '../../../components/ClassPreview.astro';
`;
        if (example) {
            page += `\n<ClassPreview slug="${family.id}" />\n\n<details>\n<summary>The markup</summary>\n\n\`\`\`html\n${example}\n\`\`\`\n\n</details>\n`;
        }
        if (prose) page += `\n${mdxSafe(prose)}\n`;
        page += `\n## Classes\n\n${family.classes.map((c) => `\`.${c}\``).join(' · ')}\n`;
        page += `\nThe tokens these read are on the [CSS variables](/reference/css-variables/) reference; every class of the kit, on one page, is the [classes reference](/reference/classes/).\n`;
        page += `\n{/* Generated from ${family.path} by apps/docs/scripts/gen-css-classes.mjs — edit the stylesheet's header comment, not this file. */}\n`;
        if (!claimedBy.has(family.id)) kitPages.push({ file: join(KIT_DIR, `${family.id}.mdx`), page });
        kitPieces.set(`${family.id}.classes.mdx`, `{/* Generated by ${KIT_MARKER}. */}\n\n${classList(family.classes)}\n`);
        kitIndex.push({
            group: group.title,
            id: family.id,
            href: claimedBy.has(family.id) ? `/components/${claimedBy.get(family.id)}/` : `/kit/${family.id}/`,
            name,
            desc: firstSentence(prose) || `The ${name} classes, with their markup.`,
        });
        kitData.push({
            id: family.id,
            name,
            group: group.title,
            sheet: family.path,
            summary: firstSentence(prose),
            prose,
            example,
            classes: family.classes,
        });
    }
}

/*
 * A sheet lists every class its selectors name, so `.aparte-icon` is in the button's list
 * (an icon inside a button) as well as the icon's. A class shared that way belongs to the
 * family that defines its parts — `aparte-icon--sm` is the icon's — and so do its variables.
 */
const baseCount = new Map();
for (const f of kitData) for (const b of basesOf(f.classes)) baseCount.set(b, (baseCount.get(b) ?? 0) + 1);
for (const f of kitData) {
    const own = basesOf(f.classes).filter(
        (b) => baseCount.get(b) === 1 || f.classes.some((c) => c.startsWith(`${b}--`) || c.startsWith(`${b}__`)),
    );
    kitPieces.set(`${f.id}.vars.mdx`, `{/* Generated by ${KIT_MARKER}. */}\n\n${varsPiece(own)}`);
}

/* A floor here too: a kit section with three pages is a matcher that stopped matching. */
const KIT_FLOOR = 15;
if (kitData.length < KIT_FLOOR) {
    console.error(`[gen-css-classes] only ${kitData.length} kit families, floor is ${KIT_FLOOR}. A family is a banner in its sheet; either the banners moved or the matcher did.`);
    process.exit(1);
}
mkdirSync(KIT_DIR, { recursive: true });
let kitWrote = 0;
for (const { file, page } of kitPages) if (writeIfChanged(file, page)) kitWrote += 1;
// Sweep — of this script's own pages only: a family claimed since the last run takes its page with it.
const keptKit = new Set(kitPages.map(({ file }) => file));
for (const name of readdirSync(KIT_DIR)) {
    const file = join(KIT_DIR, name);
    if (!name.endsWith('.mdx') || name === 'index.mdx' || keptKit.has(file)) continue;
    if (readFileSync(file, 'utf8').includes(KIT_MARKER)) rmSync(file);
}
mkdirSync(KIT_PIECES, { recursive: true });
for (const [name, body] of kitPieces) writeIfChanged(join(KIT_PIECES, name), body);
for (const name of readdirSync(KIT_PIECES)) if (!kitPieces.has(name)) rmSync(join(KIT_PIECES, name));

mkdirSync(join(GENERATED, 'api'), { recursive: true });
writeIfChanged(join(GENERATED, 'api', 'kit.json'), `${JSON.stringify(kitData, null, 2)}\n`);

/*
 * The section's front door (#63 caught it missing: the llms preamble cited /kit/ and
 * the route 404'd — no page, because the sidebar autogenerates the GROUP without an
 * index). Three screens built with nothing else (src/data/demos/kit.ts), then a table of
 * contents, one line per family — deliberately NOT a gallery of every preview on one page,
 * which was built once and rejected by the maintainer.
 */
{
    let md = `---
title: ${yaml(`UI Kit for an AI Chat App — plain CSS classes, ${kitData.length} families`)}
description: ${yaml(`${kitData.length} families of plain CSS classes for the chrome around a chat — buttons, fields, tabs, dialogs, avatars, the sidebar — themed by the same variables as the chat itself.`)}
sidebar:
  order: 0
  label: Overview
---

import Variant from '../../../components/catalog/Variant.astro';

The screens around a chat need buttons, fields and menus too. These are **plain classes on plain
elements**: no component to import, no framework, no shadow DOM. Copy the markup, and restyle it with
the same [CSS variables](/reference/css-variables/) the chat reads.

<Variant id="kit-screen-settings" />

<Variant id="kit-screen-team" />

<Variant id="kit-screen-document" />

Each family has one page, its live preview first. Every class on one page is the
[classes reference](/reference/classes/).
`;
    let lastGroup = '';
    for (const f of kitIndex) {
        if (f.group !== lastGroup) {
            md += `\n## ${f.group}\n\n`;
            lastGroup = f.group;
        }
        md += `- **[${f.name}](${f.href})** — ${mdxSafe(f.desc)}\n`;
    }
    md += `\n{/* Generated from the sheets of packages/core and packages/plugins/kit by apps/docs/scripts/gen-css-classes.mjs — edit the stylesheets' header comments, not this file. */}\n`;
    if (writeIfChanged(join(KIT_DIR, 'index.mdx'), md)) kitWrote += 1;
}

mkdirSync(dirname(OUT), { recursive: true });
mkdirSync(GENERATED, { recursive: true });
writeIfChanged(
    join(GENERATED, 'class-previews.ts'),
    `/* Generated from the sheets of packages/core and packages/plugins/kit by apps/docs/scripts/gen-css-classes.mjs\n` +
        ` — edit the stylesheet's header comment, not this file. */\n\n` +
        `export interface ClassPreview {\n` +
        `    /** The sheet's slug, which is also the route segment. */\n` +
        `    slug: string;\n` +
        `    /** The family's human name, for the document title. */\n` +
        `    name: string;\n` +
        `    /** The example from the sheet's own header, verbatim. */\n` +
        `    markup: string;\n` +
        `}\n\n` +
        `export const CLASS_PREVIEWS: ClassPreview[] = ${JSON.stringify(previews, null, 4)};\n`,
);
const wrote = writeIfChanged(OUT, md);
console.log(
    `[gen-css-classes] ${wroteOrNot(wrote)} ${total} classes across ${sheets.length} sheets ` +
        `(${previews.length} with a live example) → ${OUT}; kit: ${kitData.length} families, ${kitPages.length} pages (${kitWrote} written) → ${KIT_DIR}`,
);
