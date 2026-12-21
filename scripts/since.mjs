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
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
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
const pending = readdirSync(CHANGESETS).some((f) => f.endsWith('.md') && f !== 'README.md');

function fail(problems) {
    console.error(`\n[since] ${problems.length} problem(s):\n`);
    for (const p of problems) console.error(`  - ${p}`);
    process.exit(1);
}

/** What the tree has today, section by section of `since.json`. */
const today = {
    names: { label: 'name', keys: flattenSurface(readJson(flag('--snapshot') ?? 'apps/docs/src/data/frozen-surface.json')) },
};

const problems = [];
const sections = {};
for (const [section, { label, keys }] of Object.entries(today)) {
    if (!keys.length) fail([`the list of ${label}s is empty, so nothing below would mean anything.`]);
    const groups = since[section] ?? {};
    const live = new Set(keys);
    const dated = new Set();
    for (const [group, list] of Object.entries(groups)) {
        if (group !== UNDATED && compareVersions(group, current) > 0) {
            problems.push(`${label}s are dated ${group}, later than the current version ${version}.`);
        }
        for (const key of list) {
            if (dated.has(key)) problems.push(`${label} dated twice: ${key}`);
            dated.add(key);
        }
    }
    sections[section] = {
        label,
        groups,
        total: keys.length,
        undated: keys.filter((key) => !dated.has(key)),
        stale: [...dated].filter((key) => !live.has(key)),
    };
}
if (problems.length) fail(problems);

if (process.argv.includes('--stamp')) {
    if (pending) fail(['a changeset is pending: the version is not known yet. This runs at the end of `pnpm version-packages`.']);
    for (const [section, { label, groups, undated, stale }] of Object.entries(sections)) {
        if (undated.length && groups[current]) {
            fail([`${current} is already released, and ${undated.length} new ${label}(s) cannot join it: ${undated.join(', ')}`]);
        }
        const gone = new Set(stale);
        const kept = Object.fromEntries(Object.entries(groups).map(([group, list]) => [group, list.filter((key) => !gone.has(key))]));
        since[section] = sortGroups(undated.length ? { ...kept, [current]: undated } : kept);
        console.log(`[since] dated ${undated.length} ${label}(s) as ${current}, dropped ${stale.length}.`);
    }
    writeFileSync(SINCE, `${JSON.stringify(since, null, 2)}\n`);
} else {
    for (const { label, total, undated, stale } of Object.values(sections)) {
        if (pending) {
            if (undated.length) console.log(`[since] note: ${undated.length} ${label}(s) will be dated at the next version.`);
        } else {
            for (const key of undated) problems.push(`undated ${label}: ${key} — add a changeset; the release that ships it will date it.`);
            for (const key of stale) problems.push(`stale ${label}: ${key} is dated but gone — add a changeset; the next release drops it.`);
        }
        console.log(`[since] read ${total} ${label}(s).`);
    }
    if (problems.length) fail(problems);
    console.log('[since] OK');
}
