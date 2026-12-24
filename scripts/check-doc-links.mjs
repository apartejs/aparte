/**
 * Every internal link and anchor on the BUILT docs site resolves.
 *
 * Built HTML, not markdown source, and that is the point: four of the site's
 * reference pages are GENERATED and git-ignored, so a checker reading the sources
 * cannot see them — it would either skip the generated pages or report every link
 * into them as broken. The build is also where a rename actually lands.
 *
 * Run after `pnpm --filter @aparte-workspace/docs build` (CI does exactly that).
 *
 * A site built for a folder of its domain (`DOCS_BASE=/next/`) is checked with the same folder,
 * `--base /next/`: the links are the same ones, and nothing on a page may leave the folder. A
 * link that forgot it works all the same, on the site at the root, so nobody would report it.
 * `--channel next` or `--channel archive` adds what a site that is not the stable one owes its
 * readers: no page a search engine may list, and in the archive no command that would install
 * another major than the one the page describes.
 */
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { parseArgs } from 'node:util';
import { HOME, hideFromSearch, outsideBase } from '../apps/docs/src/lib/addresses.mjs';
import { installCommands, textOf, unpinnedInstalls } from '../apps/docs/src/lib/installs.mjs';
import { readSite } from '../apps/docs/src/lib/site.mjs';
import { publishable } from './publishable.mjs';

const DIST = 'apps/docs/dist';

let site;
try {
    const { values } = parseArgs({ options: { base: { type: 'string' }, channel: { type: 'string' } } });
    // The build's own reading of the settings, so none can be spelled here in a way the build refuses.
    site = readSite({ DOCS_BASE: values.base, DOCS_CHANNEL: values.channel, DOCS_SITE: process.env.DOCS_SITE });
} catch (error) {
    console.error(`\n[doc-links] ${error.message}\n`);
    process.exit(1);
}
const { base: BASE, channel: CHANNEL, site: SITE } = site;
const AS_BUILT = BASE === '/' && CHANNEL === 'stable' ? '' : ` (${CHANNEL} site, under ${BASE})`;
/** An address of the built site, as the route it is in `dist`: the folder is only in the links. */
const fromBase = (href) => (href.startsWith(BASE) ? `/${href.slice(BASE.length)}` : href);

if (!existsSync(DIST)) {
    console.error(`\n[doc-links] ${DIST} not found — build the docs first:\n  pnpm --filter @aparte-workspace/docs build\n`);
    process.exit(1);
}

function* walk(dir, wanted = /\.html$/) {
    for (const name of readdirSync(dir)) {
        const path = join(dir, name);
        if (statSync(path).isDirectory()) yield* walk(path, wanted);
        else if (wanted.test(path)) yield path;
    }
}

const pages = [...walk(DIST)];

if (BASE !== '/' || SITE !== HOME) {
    const strays = new Map();
    for (const file of pages) {
        for (const address of outsideBase(readFileSync(file, 'utf8'), BASE, SITE)) {
            const seen = strays.get(address) ?? { count: 0, page: relative(DIST, file).split(sep).join('/') };
            strays.set(address, { ...seen, count: seen.count + 1 });
        }
    }
    if (strays.size) {
        const list = [...strays].sort((a, b) => b[1].count - a[1].count);
        console.error(`\n[doc-links] ${strays.size} address(es) leave ${SITE}${BASE}, ${list.reduce((n, [, s]) => n + s.count, 0)} times:\n`);
        for (const [address, { count, page }] of list.slice(0, 40)) console.error(`  ${address} — ${count} time(s), first in ${page}`);
        if (list.length > 40) console.error(`  … and ${list.length - 40} more`);
        console.error('\nA link meant for the site at the root says so with `data-stable`.\n');
        process.exit(1);
    }
}

/** url path (with trailing slash) -> the set of ids on that page */
const idsByRoute = new Map();

const routeOf = (file) => {
    const rel = relative(DIST, file).split(sep).join('/');
    if (rel === 'index.html') return '/';
    if (rel.endsWith('/index.html')) return `/${rel.slice(0, -'/index.html'.length)}/`;
    return `/${rel.replace(/\.html$/, '')}`;
};

for (const file of pages) {
    const html = readFileSync(file, 'utf8');
    const ids = new Set();
    for (const m of html.matchAll(/\sid="([^"]+)"/g)) ids.add(m[1]);
    for (const m of html.matchAll(/\sname="([^"]+)"/g)) ids.add(m[1]);
    idsByRoute.set(routeOf(file), ids);
}

if (CHANNEL !== 'stable') {
    const problems = [];
    for (const file of pages) {
        const html = readFileSync(file, 'utf8');
        if (hideFromSearch(html) !== html) problems.push(`${relative(DIST, file)} lets a search engine list it`);
        // The tag, or the script of a template's page that adds it.
        if (/<script[^>]*\sdata-website-id=|dataset\.websiteId/.test(html)) problems.push(`${relative(DIST, file)} counts its visits with the stable site's`);
    }
    // Counted rather than asked of each page: a demo's frame and a moved page are not pages to read.
    const bannered = pages.filter((file) => /<a [^>]*\sdata-stable[\s>]/.test(readFileSync(file, 'utf8'))).length;
    if (bannered < 200) problems.push(`only ${bannered} pages lead back to the stable site`);
    for (const name of readdirSync(DIST)) if (/^sitemap.*\.xml$/.test(name)) problems.push(`${name} lists pages that ask not to be listed`);
    if (CHANNEL === 'archive') {
        const packages = publishable('.');
        const read = { html: 0, text: 0 };
        // The changelog says what a release brought, in its own words: history, not a command to copy.
        for (const file of [...pages, ...walk(DIST, /\.(?:md|txt)$/)].filter((f) => !relative(DIST, f).startsWith('changelog'))) {
            const body = readFileSync(file, 'utf8');
            const isHtml = file.endsWith('.html');
            const page = isHtml ? textOf(body) : body;
            read[isHtml ? 'html' : 'text'] += installCommands(page, packages).length;
            for (const command of unpinnedInstalls(page, packages)) problems.push(`${relative(DIST, file)} → ${command.trim()}`);
        }
        // Measured at 63 on the pages and more in their text versions: a floor under each, since one read
        // as nothing would leave the other to pass for both.
        for (const [kind, count] of Object.entries(read)) {
            if (count < 30) problems.push(`only ${count} install commands found in the ${kind} files: this pass is reading nothing`);
        }
    }
    if (problems.length) {
        console.error(`\n[doc-links] ${problems.length} thing(s) a site on the "${CHANNEL}" channel must not carry:\n`);
        for (const p of [...new Set(problems)].slice(0, 40)) console.error(`  ${p}`);
        console.error('');
        process.exit(1);
    }
}

/*
 * A REDIRECT is not an orphan, and the first run of the reachability pass below called two
 * of them one. A redirect page's whole job is a meta refresh, so the shape is detectable and
 * needs no list: nothing SHOULD link to a redirect — that is what makes it a redirect.
 *
 * Detected rather than named, because a name is a list somebody has to maintain and the
 * next redirect would fail the build for being correct.
 */
const isRedirectStub = (file) =>
    /<meta\s+http-equiv="refresh"/i.test(readFileSync(file, 'utf8'));
const redirects = new Set(pages.filter(isRedirectStub).map(routeOf));
/** Where each redirect page sends its reader: its canonical link, as a route. */
const movedTo = new Map(pages.filter(isRedirectStub).map((file) => [
    routeOf(file),
    (readFileSync(file, 'utf8').match(/<link rel="canonical" href="([^"]+)"/)?.[1] ?? '').replace(/^https?:\/\/[^/]+/, ''),
].map(fromBase)));

const broken = [];
let checked = 0;
/** Every route some page links TO — the other half of "the links resolve". */
const linkedTo = new Set();

for (const file of pages) {
    const from = routeOf(file);
    const html = readFileSync(file, 'utf8');
    // A redirect page links to its destination, and that link must resolve like any other —
    // but it does not make the destination REACHABLE: a hundred redirect pages pointing at a
    // page nothing else links to would otherwise hide exactly the orphan the pass below hunts.
    const countsAsInbound = !redirects.has(from);
    for (const m of html.matchAll(/<a\b[^>]*\shref="([^"]+)"[^>]*>/g)) {
        // A link to the site at the root, from a build that is not it: no page here to check.
        if (BASE !== '/' && /\sdata-stable[\s=>]/.test(m[0])) continue;
        const href = fromBase(m[1]);
        // External, in-page-only, and non-navigational hrefs are out of scope.
        if (/^(?:[a-z]+:|\/\/)/i.test(href)) continue;
        if (href.startsWith('#')) {
            checked++;
            if (!idsByRoute.get(from)?.has(decodeURIComponent(href.slice(1)))) {
                broken.push(`${from} → ${href} (no such anchor on this page)`);
            }
            continue;
        }
        if (!href.startsWith('/')) continue; // relative asset links: not routes
        checked++;
        const [beforeHash, hash] = href.split('#');
        // A query string never changes which static page is served (`?anatomy=`, `?fill` on a
        // preview's Open link): the route is the path before it.
        const rawPath = beforeHash.split('?')[0];
        const path = rawPath.endsWith('/') || /\.[a-z0-9]+$/i.test(rawPath) ? rawPath : `${rawPath}/`;
        if (!idsByRoute.has(path)) {
            // Could be a static asset (og image, txt, xml) rather than a page.
            if (existsSync(join(DIST, path.replace(/^\//, '')))) continue;
            broken.push(`${from} → ${href} (no such page)`);
            continue;
        }
        if (countsAsInbound) linkedTo.add(path);
        if (hash && !idsByRoute.get(path).has(decodeURIComponent(hash))) {
            broken.push(`${from} → ${href} (page exists, anchor does not)`);
        }
    }
}

if (broken.length) {
    console.error(`\n[doc-links] ${broken.length} broken internal link(s) of ${checked} checked:\n`);
    for (const b of [...new Set(broken)].sort()) console.error(`  ${b}`);
    console.error('');
    process.exit(1);
}

/*
 * ── Reachability ─────────────────────────────────────────────────────────────
 *
 * Everything above proves that every link RESOLVES. It says nothing about whether a page
 * is REACHED, and the cold audit proved the gap by sabotage: an unreferenced page raised
 * the count to 40 pages and passed clean.
 *
 * That is the failure ratified decision #4 records THREE times — a capability that ships
 * documented and unreachable, which is functionally undocumented. The first external
 * consumer built his own bar under the chat rather than find slots that existed, because
 * they were cited in one clause on a page he had read.
 *
 * Starlight's sidebar is autogenerated per DIRECTORY, so a page inside `guides/`,
 * `frameworks/`, `plugins/`, `reference/` or `providers/` is linked from every page and
 * safe. A page in a NEW top-level content directory builds a live route, appears in no
 * sidebar, and is reachable only by typing the URL. Nothing failed.
 *
 * The home page is its own root and links inward rather than being linked to, and the
 * machine-readable endpoints are meant to be fetched, not navigated.
 */
// '/' links inward rather than being linked to; llms*.txt are meant to be FETCHED by a
// model, not navigated; '/404' is served on a miss and by definition nothing links to it.
const REACH_EXEMPT = new Set(['/', '/llms.txt/', '/llms-full.txt/', '/404']);

// Redirect pages (detected above) are exempt here too: nothing should link to them.
const orphans = [...idsByRoute.keys()]
    .filter((route) => !REACH_EXEMPT.has(route) && !redirects.has(route) && !linkedTo.has(route))
    .sort();

if (orphans.length) {
    console.error(`\n[doc-links] ${orphans.length} built page(s) that NOTHING links to:\n`);
    for (const o of orphans) console.error(`  ${o}`);
    console.error(
        '\nEach one builds a live route that no reader can find. Link it from a page that is\n'
        + 'itself reachable, or put it in one of the sidebar directories, or — if it is meant\n'
        + 'to be fetched rather than navigated — add it to REACH_EXEMPT in this script with a\n'
        + 'reason.\n'
        + '\nThis is ratified decision #4: "a capability cited in passing, with no example, is\n'
        + 'functionally invisible". A page nothing links to is the same defect, one level up.\n',
    );
    process.exit(1);
}

/*
 * ── What the site's own CONFIG cites must exist among the built pages (#63) ──
 *
 * The llms.txt preamble and the sidebar name routes in `astro.config.mjs` without
 * rendering an <a> for the link walk above to see: the preamble cited a route among
 * its documentation sets while nothing built its index page, and no check could
 * notice. Collected here: every quoted absolute route ('/why/'), every route cited
 * inside prose strings (', /compare/.'), and every `paths: […]` entry of the llms
 * customSets (plain entries as routes, `dir/**` globs as prefixes that must match at
 * least one built page) — those live in `src/data/llms-sets.mjs`, which the config imports.
 */
const configSrc = ['apps/docs/astro.config.mjs', 'apps/docs/src/data/llms-sets.mjs']
    .map((file) => readFileSync(file, 'utf8'))
    .join('\n');
const citedRoutes = new Set();
const citedPrefixes = new Set();
for (const m of configSrc.matchAll(/'(\/[a-z0-9-]+(?:\/[a-z0-9-]+)*\/)'/g)) citedRoutes.add(m[1]);
// Any depth, and an anchor after it: this read only one segment (`/compare/`), so the
// preamble's `/plugins/approval/`, `/guides/math/` or `/guides/tools/#…` were never checked.
for (const m of configSrc.matchAll(/[\s(](\/[a-z0-9-]+(?:\/[a-z0-9-]+)*\/)(?:#[a-z0-9-]+)?[.,\s)]/g)) citedRoutes.add(m[1]);
const pathArrays = [...configSrc.matchAll(/paths:\s*\[([^\]]*)\]/g)];
for (const [, body] of pathArrays) {
    for (const m of body.matchAll(/'([a-z0-9-]+(?:\/[a-z0-9-]+)*?)(\/\*\*)?'/g)) {
        if (m[2]) citedPrefixes.add(`/${m[1]}/`);
        else citedRoutes.add(`/${m[1]}/`);
    }
}
if (pathArrays.length === 0) {
    // A corpus that silently shrinks is the failure worth catching: the llms
    // customSets moved or changed shape, and this pass would be reading nothing.
    console.error('\n[doc-links] FAIL: no `paths: […]` arrays found in astro.config.mjs or src/data/llms-sets.mjs — the llms customSets moved; update this check rather than letting it go blind.\n');
    process.exit(1);
}
const missingCited = [...citedRoutes].filter((r) => !idsByRoute.has(r) && !redirects.has(r)).sort();
const emptyPrefixes = [...citedPrefixes].filter((p) => ![...idsByRoute.keys()].some((r) => r.startsWith(p))).sort();
// A moved address answers 200 with a page that only redirects, in JavaScript and a meta
// refresh — fine for an old link from elsewhere, which is why the walk accepts it. The
// site's own config is not an old link: the llms.txt preamble is read by crawlers that run
// no script, so citing a moved address told them "Moved to…" in place of the page (three
// /plugins/ routes, found by the 2026-10-28 audit). It cites the destination instead.
const movedCited = [...citedRoutes].filter((r) => redirects.has(r)).sort();
if (missingCited.length || emptyPrefixes.length || movedCited.length) {
    console.error('\n[doc-links] the site\'s own config cites what the build does not contain:\n');
    for (const r of missingCited) console.error(`  ${r} — cited in the site config, no built page`);
    for (const r of movedCited) console.error(`  ${r} — cited in the site config, a moved address: cite ${movedTo.get(r) || 'where it moved'}`);
    for (const p of emptyPrefixes) console.error(`  ${p}** — a customSets glob that matches nothing`);
    console.error('\nA route named in the llms preamble or the sidebar is a promise to a reader\nthe link walk cannot see. Build the page, or stop citing it.\n');
    process.exit(1);
}

/**
 * A floor on what was actually inspected.
 *
 * Without it this script's happiest output is `OK: 0 links` — which is what a
 * broken selector, a renamed build directory or an Astro output change would
 * produce, and it would read as a pass. `check-attr-escaping` learned the same
 * lesson the hard way and carries the same guard. Measured at ~2860 links across
 * 38 pages; the floor sits well below that so adding or removing a page never
 * trips it, while a collapse cannot hide.
 */
const CHECKED_FLOOR = 1500;
const PAGES_FLOOR = 25;
if (checked < CHECKED_FLOOR || pages.length < PAGES_FLOOR) {
    console.error(
        `\n[doc-links] FAIL: only ${checked} links across ${pages.length} pages `
        + `(floors: ${CHECKED_FLOOR} links, ${PAGES_FLOOR} pages).\n`
        + '  Zero broken links out of almost nothing is not a pass, it is a matcher that\n'
        + '  stopped matching — a renamed dist directory, a changed Astro output shape, or\n'
        + '  a docs build that did not run. Check the build before lowering these.\n',
    );
    process.exit(1);
}

console.log(`[doc-links] OK: ${checked} internal links and anchors across ${pages.length} built pages all resolve, and every page is reachable${AS_BUILT}.`);
