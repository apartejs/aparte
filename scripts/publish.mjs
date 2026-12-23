#!/usr/bin/env node
/*
 * `changeset publish`, on this branch's channel. The only way packages leave this repository:
 * without `--tag`, changesets passes `--tag latest` itself, which overrides npm's own refusal
 * and, from a maintenance branch, takes `latest` back to an older major.
 *
 * Usage (part of `pnpm release` and of `ci.yml`'s `release` job): node scripts/publish.mjs
 */
import { execFileSync, execSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { RELEASE_BRANCHES, channelRefusal, channelTags, inPreMode, publishable } from './publishable.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

function fail(message) {
    console.error(`[publish] refused, nothing was published: ${message}.`);
    process.exit(1);
}

const packages = publishable(root);
if (packages.length === 0) fail('found no publishable package');
const branch = execFileSync('git', ['rev-parse', '--abbrev-ref', 'HEAD'], { cwd: root, encoding: 'utf8', windowsHide: true }).trim();
if (!RELEASE_BRANCHES.includes(branch)) fail(`on \`${branch}\`, and a release leaves from \`${RELEASE_BRANCHES.join('`, `')}\``);
const refusal = channelRefusal(root, packages, branch);
if (refusal) fail(refusal);

const pre = inPreMode(root);
if (pre) {
    // The first version npm ever sees of a package becomes its `latest`, whatever the tag, and
    // changesets sends a package that only has pre-releases to `latest` too.
    for (const { name } of packages) {
        const res = await fetch(`https://registry.npmjs.org/${name.replace('/', '%2F')}`);
        if (!res.ok && res.status !== 404) fail(`npm answered ${res.status} for ${name}`);
        const versions = res.ok ? Object.keys((await res.json()).versions ?? {}) : [];
        if (!versions.some((version) => !version.includes('-'))) {
            fail(`${name} has no regular version on npm, so this pre-release would become its \`latest\`. Publish an empty 0.0.0 of it first`);
        }
    }
}

// Pre mode refuses `--tag`: it takes its tag from .changeset/pre.json.
execSync(`pnpm changeset publish${pre ? '' : ` --tag ${channelTags(root)[0]}`}`, { cwd: root, stdio: 'inherit', windowsHide: true });
