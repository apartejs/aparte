#!/usr/bin/env node
/*
 * Brings a stable release into `next`. Run it on `next`, on a clean tree, after EVERY release
 * from `main`, never before one:
 *
 *   node scripts/merge-main.mjs [stable]     # default: origin/main, fetched first
 *
 * It leaves a merge commit on `sync/<version>`: the pull request to open against `next`. That
 * one is merged with a MERGE COMMIT, never squashed nor rebased: git finds what the two lines
 * share by following the parents, and without them every conflict comes back the next time.
 *
 * Merged by git alone the two lines conflict on every manifest and every changelog, 97 files
 * for one release. Rules settle those, and only those:
 *
 *   numbers     while `next` still carries a stable version, the numbers, the peer ranges and
 *               the changelogs of main are taken. Once it is in `2.0.0-next.N`, it keeps its
 *               own: they are written over a copy of main first, so git sees no change there.
 *   changelogs  in `2.0.0-next.N`, rebuilt section by section, the highest version first.
 *   dates       `since.json` name by name, `lastmod.json` page by page.
 *   the rest of what a script generates   next's, to be regenerated.
 *
 * A conflict anywhere else stops it, the merge left open for a person to finish.
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { lower } from './publishable.mjs';
import { compareVersions, sortGroups } from './since-lib.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const DATA = 'apps/docs/src/data';
const SINCE = `${DATA}/since.json`;
const LASTMOD = `${DATA}/lastmod.json`;
const REGENERATED = ['pnpm-lock.yaml', ...['frozen-surface', 'size-budget', 'test-counts'].map((name) => `${DATA}/${name}.json`)];

// The root changelog is over a megabyte, Node's default buffer: `git show` of it failed, and
// read as "this file does not exist there" it was skipped without a word.
const raw = (args, options = {}) => execFileSync('git', args, {
    cwd: root, encoding: 'utf8', windowsHide: true, maxBuffer: 1 << 28, stdio: ['pipe', 'pipe', 'pipe'], ...options,
});
const git = (...args) => raw(args).trim();
const lines = (...args) => git(...args).split('\n').filter(Boolean);
const succeeds = (...args) => { try { raw(args); return true; } catch { return false; } };
/** A file at a commit, byte for byte, or `null` where it does not exist. */
const at = (rev, file) => (succeeds('cat-file', '-e', `${rev}:${file}`) ? raw(['show', `${rev}:${file}`]) : null);
const jsonAt = (rev, file) => JSON.parse(at(rev, file) ?? '{}');
const read = (file) => readFileSync(join(root, file), 'utf8');
const save = (file, text) => { writeFileSync(join(root, file), text); git('add', '--', file); };
const conflicts = () => lines('diff', '--name-only', '--diff-filter=U');

function fail(message) {
    console.error(`[merge-main] ${message}`);
    process.exit(1);
}

// ── What it refuses ──────────────────────────────────────────────────────────────────────
const branch = git('rev-parse', '--abbrev-ref', 'HEAD');
if (branch !== 'next') fail(`on \`${branch}\`: this brings a stable release into \`next\`, run it there.`);
if (git('status', '--porcelain')) fail('the working tree is not clean.');
if (!process.argv[2]) {
    git('fetch', '--quiet', 'origin', 'main', 'next');
    if (!succeeds('merge-base', '--is-ancestor', 'origin/next', 'HEAD')) fail('`next` is behind origin/next: run `git merge --ff-only origin/next` first.');
}
const from = process.argv[2] ?? 'origin/main';
const next = git('rev-parse', 'HEAD');
const stable = git('rev-parse', from);
if (succeeds('merge-base', '--is-ancestor', stable, next)) fail(`\`next\` already has everything of ${from}.`);

/** A changeset names its packages between its two `---`. An empty one releases nothing. */
const namesAPackage = (note) => /^---\r?\n([\s\S]*?)^---/m.exec(note)?.[1].trim() !== '';
const waiting = lines('ls-tree', '--name-only', stable, '.changeset/')
    .filter((file) => file.endsWith('.md') && !file.endsWith('/README.md') && namesAPackage(at(stable, file)));
if (waiting.length) {
    fail(`${from} has changes it has not released (${waiting.join(', ')}). Release them first: a note `
        + 'both lines consume is in no section of the next major.');
}

// ── The numbers ──────────────────────────────────────────────────────────────────────────
const CORE = 'packages/core/package.json';
const version = jsonAt(stable, CORE).version;
const nextVersion = jsonAt(next, CORE).version;
const prerelease = nextVersion.includes('-');
const sync = `sync/${version}`;
if (prerelease && lower(nextVersion, version)) fail(`${from} has shipped ${version}, which ends the pre-releases of it: move \`next\` up with \`git merge --ff-only ${from}\`.`);
if (succeeds('rev-parse', '--verify', '--quiet', `refs/heads/${sync}`) && !succeeds('merge-base', '--is-ancestor', sync, next)) {
    fail(`\`${sync}\` exists, with commits \`next\` does not have: this would drop them. Go on from there, or delete it.`);
}
const PEER = /("@aparte\/[^"]+"\s*:\s*")(>=[^"]+)(")/g;

/** The one range every internal peer has at a commit, read rather than computed: `check:peer-ranges` owns its shape. */
function rangeAt(rev) {
    for (const file of lines('ls-tree', '-r', '--name-only', rev, 'packages/').filter((path) => path.endsWith('/package.json'))) {
        const [match] = at(rev, file).matchAll(PEER);
        if (match) return match[2];
    }
    return null;
}
/** A manifest's text with another version and other internal ranges, and nothing else touched. */
function renumber(text, newVersion, range) {
    let out = text;
    if (newVersion) out = out.replace(/("version"\s*:\s*")[^"]+(")/, `$1${newVersion}$2`);
    if (range) out = out.replace(PEER, `$1${range}$3`);
    return out;
}

/** `stable` with the numbers of `next` on it, as a commit no branch holds; `stable` itself when nothing differs. */
function renumberedStable() {
    const range = rangeAt(next);
    const dir = mkdtempSync(join(tmpdir(), 'merge-main-'));
    const env = { ...process.env, GIT_INDEX_FILE: join(dir, 'index') };
    try {
        raw(['read-tree', stable], { env });
        let entries = '';
        for (const file of lines('ls-tree', '-r', '--name-only', stable).filter((path) => /(^|\/)package\.json$/.test(path))) {
            const text = at(stable, file);
            const pkg = JSON.parse(text);
            const own = jsonAt(next, file).version;
            const renumbered = renumber(text, pkg.version && (own ?? (pkg.version === version ? nextVersion : null)), range);
            if (renumbered !== text) entries += `100644 ${raw(['hash-object', '-w', '--stdin'], { input: renumbered }).trim()}\t${file}\n`;
        }
        if (!entries) return stable;
        raw(['update-index', '--index-info'], { env, input: entries });
        const tree = raw(['write-tree'], { env }).trim();
        return git('commit-tree', tree, '-p', stable, '-m', `chore: ${version} with the version numbers of next`);
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
}

// ── The merge ────────────────────────────────────────────────────────────────────────────
const theirs = prerelease ? renumberedStable() : stable;
git('checkout', '--quiet', '-B', sync, next);
succeeds('merge', '--no-ff', '--no-commit', theirs);
if (!succeeds('rev-parse', '--verify', '--quiet', 'MERGE_HEAD')) fail(`git could not start the merge of ${from} (run \`git merge ${from}\` to see why).`);
console.log(`[merge-main] ${from} (${version}) into next (${nextVersion}); conflicts before the rules: ${conflicts().join(', ') || 'none'}`);

if (prerelease) {
    const split = (text) => {
        const [head, ...sections] = text.split(/^(?=## \d)/m);
        return { head, sections: new Map(sections.map((section) => [/^## (\S+)/.exec(section)[1], section.trimEnd()])) };
    };
    for (const file of new Set(lines('ls-files', '*CHANGELOG.md'))) {
        const [ours, other] = [at(next, file), at(stable, file)];
        if (ours === null || other === null || ours === other) continue; // on one side only: git is right already
        const mine = split(ours);
        const all = new Map([...split(other).sections, ...mine.sections]);
        const body = [...all.keys()].sort(compareVersions).reverse().map((key) => all.get(key)).join('\n\n');
        save(file, `${mine.head}${body}\n`);
    }
} else {
    // What only `next` has — a package, a peer somebody added there — is in step with main too.
    const range = rangeAt(stable);
    for (const file of new Set(lines('ls-files', 'package.json', '*/package.json'))) {
        if (conflicts().includes(file)) continue;
        const text = read(file);
        const alone = at(stable, file) === null && JSON.parse(text).version === nextVersion;
        const renumbered = renumber(text, alone ? version : null, range);
        if (renumbered !== text) save(file, renumbered);
    }
}

/** One side's change to a key, or both sides' settled by `pick`; a key either side removed is gone. */
function mergeKeys(base, ours, other, pick) {
    const merged = new Map();
    for (const key of new Set([...ours.keys(), ...other.keys()])) {
        if (base.has(key) && !(ours.has(key) && other.has(key))) continue;
        merged.set(key, ours.has(key) && other.has(key) ? pick(ours.get(key), other.get(key)) : ours.get(key) ?? other.get(key));
    }
    return merged;
}
const base = git('merge-base', next, stable);
{
    // A name is dated by the release that shipped it first: main's date wins over next's.
    const dates = (rev) => new Map(Object.entries(jsonAt(rev, SINCE).names ?? {}).flatMap(([group, names]) => names.map((name) => [name, group])));
    const groups = {};
    for (const [name, group] of mergeKeys(dates(base), dates(next), dates(stable), (_ours, stableDate) => stableDate)) (groups[group] ??= []).push(name);
    save(SINCE, `${JSON.stringify({ names: sortGroups(groups) }, null, 2)}\n`);
}
if (conflicts().includes(LASTMOD)) {
    const dates = (rev) => new Map(Object.entries(jsonAt(rev, LASTMOD)));
    const merged = mergeKeys(dates(base), dates(next), dates(stable), (a, b) => (a > b ? a : b));
    save(LASTMOD, `${JSON.stringify(Object.fromEntries([...merged].sort(([a], [b]) => a.localeCompare(b))), null, 2)}\n`);
}
const kept = conflicts().filter((path) => REGENERATED.includes(path));
for (const file of kept) {
    git('checkout', '--ours', '--', file);
    git('add', '--', file);
}
if (kept.length) {
    console.log(`[merge-main] kept as next has them, to regenerate: ${kept.join(', ')}.${kept.includes('pnpm-lock.yaml')
        ? ' A version main raised in the lockfile alone does not come back with `pnpm install`: raise it again.' : ''}`);
}

const AFTER = `Then, on ${sync}:
  pnpm install && pnpm build && pnpm frozen:update && node scripts/check-size-budget.mjs --write && pnpm test:coverage
commit what that regenerates, and open the pull request against \`next\`. Merge it with a
merge commit, never a squash nor a rebase: every conflict settled here would come back.`;

const left = conflicts();
if (left.length) fail(`conflicts a person has to settle, in ${left.join(', ')}.\nThe merge is open on ${sync}: settle them, \`git add\`, \`git commit\`. ${AFTER}`);
try {
    raw(['commit', '--quiet', '-m', `chore: merge ${version} into next`], { stdio: ['ignore', 'inherit', 'inherit'] });
} catch {
    fail(`the merge is settled and staged on ${sync}, but the commit was refused (above). Fix it — a dependency main added needs \`pnpm install\` — then \`git commit\`. ${AFTER}`);
}
console.log(`[merge-main] done: a merge commit on ${sync}. ${AFTER}`);
