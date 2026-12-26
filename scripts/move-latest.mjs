#!/usr/bin/env node
/*
 * Take `latest` back to a version that works, when the one just released does not.
 *
 *   node scripts/move-latest.mjs --to 1.22.1 --dry   # what would move
 *   node scripts/move-latest.mjs --to 1.22.1         # moves `latest` and `beta` of the packages released together
 *
 * Nothing is unpublished: a version on npm stays for whoever pinned it. An install that names no
 * version gets the one given here again, and `align-dist-tags.mjs` never would, since it moves no
 * tag down.
 *
 * Everything is read before anything moves: a registry that answers for half of the packages would
 * leave an app with two majors of them. A package with no such version is named and left where it
 * is, and so are the ones with a number of their own.
 */
import { execSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { lower, onTheirOwn, train } from './publishable.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const dry = process.argv.includes('--dry');
const to = process.argv[process.argv.indexOf('--to') + 1];
/** The tags an install that names no version reads, or that old READMEs told people to write. */
const TAGS = ['latest', 'beta'];

function stop(why) {
    console.error(`[move-latest] refused, no tag moved: ${why}.`);
    process.exit(1);
}
if (!process.argv.includes('--to') || !to) stop('say the version to go back to, `--to 1.22.1`');
try { lower(to, to); } catch { stop(`"${to}" is not a version`); }
if (to.includes('-')) stop(`${to} is a prerelease, and \`latest\` is what an install takes by itself`);

/** One composed string, `npm` being a `.cmd` on Windows (see align-dist-tags.mjs): names of this workspace and a version checked above. */
const npm = (args) => execSync(`npm ${args.join(' ')}`, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true });

const packages = train(root);
if (!packages.length) stop('found no publishable package');

console.log(`[move-latest] reading ${packages.length} packages on npm, a few seconds each. Nothing moves before every one has answered.`);
const moves = [];
const left = [];
const silent = [];
for (const { name } of packages) {
    let tags;
    try {
        tags = Object.fromEntries(npm(['dist-tag', 'ls', name]).split('\n').filter(Boolean).map((line) => line.split(':').map((part) => part.trim())));
    } catch {
        silent.push(name);
        continue;
    }
    let found = '';
    try { found = npm(['view', `${name}@${to}`, 'version']).trim(); } catch { /* npm answers an unknown version with nothing, or with an error */ }
    if (found !== to) { left.push(`${name} stays on ${tags.latest ?? 'no tag'}: it has no ${to}`); continue; }
    for (const tag of TAGS) if (tags[tag] !== to) moves.push({ name, tag, from: tags[tag] ?? '(none)' });
}
if (silent.length) stop(`npm did not answer for ${silent.join(', ')}`);
if (left.length === packages.length) stop(`no package was released as ${to}`);

const failed = [];
for (const { name, tag, from } of moves) {
    console.log(`  ${tag}: ${from} -> ${to}  ${name}`);
    if (dry) continue;
    try { npm(['dist-tag', 'add', `${name}@${to}`, tag]); } catch { failed.push(`npm dist-tag add ${name}@${to} ${tag}`); }
}
for (const line of [...left, ...onTheirOwn(root).map(({ name }) => `${name} has a number of its own, and keeps its tags`)]) console.log(`  left: ${line}`);
console.log(`[move-latest] ${moves.length - failed.length} moved to ${to}${dry ? ' (dry run)' : ''}.`);
if (failed.length) {
    console.error(`[move-latest] FAILED, run each again:\n${failed.map((line) => `  ${line}`).join('\n')}`);
    process.exit(1);
}
