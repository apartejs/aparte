#!/usr/bin/env node
/*
 * `changeset publish`, on this branch's channel. The only way packages leave this repository:
 * without `--tag`, changesets passes `--tag latest` itself, which overrides npm's own refusal
 * and, from a maintenance branch, takes `latest` back to an older major.
 *
 * Usage (part of `pnpm release` and of `ci.yml`'s `release` job):
 *   node scripts/publish.mjs                 the packages released together
 *   node scripts/publish.mjs --own <name…>   these, which carry a number of their own, first: on the
 *                                            tag `staged`, which nobody installs. `align-dist-tags.mjs
 *                                            --own` moves the real one once core is out, or `latest`
 *                                            would ask for a core npm does not have yet.
 */
import { execFileSync, execSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { RELEASE_BRANCHES, askedByName, channelRefusal, channelTags, inPreMode, onTheirOwn, train } from './publishable.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

function fail(message) {
    console.error(`[publish] refused, nothing was published: ${message}.`);
    process.exit(1);
}

const own = askedByName(root);
const packages = own ?? train(root);
if (packages.length === 0) fail('found no publishable package');
const branch = execFileSync('git', ['rev-parse', '--abbrev-ref', 'HEAD'], { cwd: root, encoding: 'utf8', windowsHide: true }).trim();
if (!RELEASE_BRANCHES.includes(branch)) fail(`on \`${branch}\`, and a release leaves from \`${RELEASE_BRANCHES.join('`, `')}\``);
const refusal = channelRefusal(root, packages, branch);
if (refusal) fail(refusal);

/** Every version of a package npm serves. */
async function versionsOf(name) {
    const res = await fetch(`https://registry.npmjs.org/${name.replace('/', '%2F')}`);
    if (!res.ok && res.status !== 404) fail(`npm answered ${res.status} for ${name}`);
    return res.ok ? Object.keys((await res.json()).versions ?? {}) : [];
}

const tagged = (tag) => execFileSync('git', ['tag', '--list', tag], { cwd: root, encoding: 'utf8', windowsHide: true }).trim() === tag;

/**
 * Whether npm serves a version. npm keeps this answer in a cache for up to five minutes, so a version
 * `--own` has just sent, which its git tag says, is read again until that time is over. It only reads.
 */
async function served({ name, version }) {
    for (const seconds of [15, 60, 240, 0]) {
        if ((await versionsOf(name)).includes(version)) return true;
        if (!seconds || !tagged(`${name}@${version}`)) return false;
        console.log(`[publish] ${name}@${version} was sent and npm does not show it yet: reading again in ${seconds} s.`);
        await new Promise((resolve) => setTimeout(resolve, seconds * 1000));
    }
}

const pre = inPreMode(root);
const out = new Map();
if (pre || own) {
    // The first version npm ever sees of a package becomes its `latest`, whatever the tag, and
    // changesets sends a package that only has pre-releases to `latest` too.
    for (const { name } of packages) {
        const versions = await versionsOf(name);
        out.set(name, versions);
        if (!versions.some((version) => !version.includes('-'))) {
            fail(`${name} has no regular version on npm, so this ${pre ? 'pre-release' : 'version'} would become its \`latest\`. Publish an empty 0.0.0 of it first`);
        }
    }
}

if (own) {
    const run = (command) => execSync(command, { cwd: root, stdio: 'inherit', windowsHide: true });
    for (const { name, version } of own) {
        // A run that stopped after npm took it finishes the rest.
        if (!out.get(name).includes(version)) run(`pnpm publish --filter ${name} --access public --no-git-checks --tag staged`);
        const tag = `${name}@${version}`;
        if (!tagged(tag)) execFileSync('git', ['tag', '-a', tag, '-m', tag], { cwd: root, stdio: 'inherit', windowsHide: true });
    }
    process.exit(0);
}
// `changeset publish` takes every version npm does not have: one of these would go out with the
// others, on their tag.
for (const pkg of onTheirOwn(root)) {
    if (!await served(pkg)) fail(`${pkg.name}@${pkg.version} is not on npm, and it goes first, by its own command: node scripts/publish.mjs --own ${pkg.name}`);
}

// Pre mode refuses `--tag`: it takes its tag from .changeset/pre.json.
execSync(`pnpm changeset publish${pre ? '' : ` --tag ${channelTags(root)[0]}`}`, { cwd: root, stdio: 'inherit', windowsHide: true });
