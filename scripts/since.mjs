#!/usr/bin/env node
/**
 * The release each public name arrived in — the "1.20+" badges of the docs.
 *
 * `apps/docs/src/data/since.json` holds every name of the frozen surface under the version
 * that first shipped it. A name is dated by the release that ships it, never by hand:
 *
 *   node scripts/since.mjs            # check — `pnpm check:since`, in the gate
 *   node scripts/since.mjs --stamp    # date the new names — end of `pnpm version-packages`
 *
 * While a changeset is pending the next version is unknown, so a name with no date only gets
 * a note. With none pending it fails: nothing would ever date that name.
 *
 * `--snapshot`, `--since`, `--changesets` and `--version` move the four inputs, for
 * `__tests__/since.test.ts`.
 */
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { UNDATED, compareVersions, flattenSurface, sortGroups, versionKey } from './since-lib.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const flag = (name) => {
    const i = process.argv.indexOf(name);
    return i === -1 ? null : process.argv[i + 1] ?? null;
};
const readJson = (file) => JSON.parse(readFileSync(resolve(ROOT, file), 'utf8'));

const SINCE = resolve(ROOT, flag('--since') ?? 'apps/docs/src/data/since.json');
const CHANGESETS = resolve(ROOT, flag('--changesets') ?? '.changeset');
const version = flag('--version') ?? readJson('packages/core/package.json').version;
const current = versionKey(version);
const since = readJson(SINCE);
// In prerelease mode a released changeset stays in the folder, and pre.json lists it.
const pre = resolve(CHANGESETS, 'pre.json');
const released = new Set(existsSync(pre) ? readJson(pre).changesets : []);
const pending = readdirSync(CHANGESETS).some((f) => f.endsWith('.md') && f !== 'README.md' && !released.has(f.slice(0, -3)));

function fail(problems) {
    console.error(`\n[since] ${problems.length} problem(s):\n`);
    for (const p of problems) console.error(`  - ${p}`);
    process.exit(1);
}

const keys = flattenSurface(readJson(flag('--snapshot') ?? 'apps/docs/src/data/frozen-surface.json'));
if (!keys.length) fail(['the frozen surface is empty, so nothing below would mean anything.']);

const problems = [];
const dated = new Set();
for (const [group, list] of Object.entries(since.names)) {
    if (group !== UNDATED && compareVersions(group, current) > 0) {
        problems.push(`names are dated ${group}, later than the current version ${version}.`);
    }
    for (const key of list) {
        if (dated.has(key)) problems.push(`name dated twice: ${key}`);
        dated.add(key);
    }
}
if (problems.length) fail(problems);

const live = new Set(keys);
const undated = keys.filter((key) => !dated.has(key));
const stale = [...dated].filter((key) => !live.has(key));

if (process.argv.includes('--stamp')) {
    if (pending) fail(['a changeset is pending: the version is not known yet. This runs at the end of `pnpm version-packages`.']);
    if (undated.length && since.names[current]) {
        fail([`${current} already has its names, and ${undated.length} more cannot join it: ${undated.join(', ')}. If ${current} is not on npm yet, add them to its list in since.json.`]);
    }
    const names = Object.fromEntries(Object.entries(since.names).map(([group, list]) => [group, list.filter((key) => live.has(key))]));
    if (undated.length) names[current] = undated;
    writeFileSync(SINCE, `${JSON.stringify({ names: sortGroups(names) }, null, 2)}\n`);
    console.log(`[since] dated ${undated.length} name(s) as ${current}, dropped ${stale.length}.`);
} else if (pending) {
    console.log(`[since] OK: ${keys.length} names; ${undated.length} name(s) will be dated at the next version.`);
} else {
    for (const key of undated) problems.push(`undated name: ${key} — add a changeset; the release that ships it will date it.`);
    for (const key of stale) problems.push(`stale name: ${key} is dated but gone — add a changeset; the next release drops it.`);
    if (problems.length) fail(problems);
    console.log(`[since] OK: ${keys.length} names, each with the release it arrived in.`);
}
