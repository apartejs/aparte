#!/usr/bin/env node
/*
 * Point this branch's dist-tags at the version that was just published.
 *
 * Why this exists: the dist-tags drifted on three releases in a row (0.3.0, 0.4.0,
 * 0.5.0) — `changeset publish` was moving `latest` and leaving the channel tag on the
 * version before, so `npm i @aparte/core@alpha` served stale bits. `scripts/publish.mjs`
 * names the tag, and this script is the check that every tag of the channel
 * (`channelTags` in `./publishable.mjs`) actually ended up on the version just built.
 *
 * On `main` that is `beta` and `latest`, aligned on purpose. `latest` is the stable line since 1.0.0, and `beta`
 * still follows it: the beta's README told everyone to install `@aparte/core@beta`, and
 * an install written that way should get the current release rather than stay on 0.32.1.
 * `alpha` was kept aligned for 0.17.0 only, a bridge for the READMEs and pins that said
 * `@alpha` for months, and left the list at the release after it: it stays on 0.17.0.
 *
 * Usage (part of `pnpm release`):
 *   node scripts/align-dist-tags.mjs [--dry]
 *   node scripts/align-dist-tags.mjs --own <name…>   the packages with a number of their own, once
 *                                                    the others are out (see `publish.mjs`)
 */
import { execSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { askedByName, channelRefusal, lower, ownTagsToAlign, tagsToAlign, train } from './publishable.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const dry = process.argv.includes('--dry');

/**
 * `npm` is a shell script (`npm.cmd` on Windows), and Node refuses to spawn a `.cmd`
 * without a shell (`EINVAL` since Node 20's Windows hardening). Without `shell: true`
 * every lookup failed as "not on npm yet" — the script would have reported a clean
 * run while moving nothing, which is worse than not having it.
 *
 * One composed string rather than an args array, which keeps Node from warning about
 * unescaped arguments: every part here is a package name, a version or a literal from
 * this workspace — nothing external is interpolated.
 */
const npm = (args) => execSync(`npm ${args.join(' ')}`, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true });

const own = askedByName(root);
const packages = own ?? train(root);
const wanted = own ? ownTagsToAlign : tagsToAlign;
if (packages.length === 0) {
    console.error('[align-dist-tags] FAIL: found no publishable package.');
    process.exit(1);
}
const refusal = channelRefusal(root, packages);
if (refusal) {
    console.error(`[align-dist-tags] refused, no tag moved: ${refusal}.`);
    process.exit(1);
}

let moved = 0;
let already = 0;
const failed = [];

for (const pkg of packages) {
    const spec = `${pkg.name}@${pkg.version}`;
    // `npm dist-tag ls`, not `npm view … dist-tags`: the packument endpoint `view` reads
    // answered 404 for several minutes after the FIRST publish of a package (0.14.0,
    // provider-scenario) while `dist-tag ls` — a different endpoint — already listed
    // both tags correctly, and the release chain stopped on a false "not on npm yet".
    let current;
    try {
        current = Object.fromEntries(
            npm(['dist-tag', 'ls', pkg.name]).split('\n').filter(Boolean)
                .map((line) => line.split(':').map((part) => part.trim())),
        );
    } catch {
        failed.push(`${pkg.name} (not on npm yet?)`);
        continue;
    }
    for (const tag of wanted(root, current)) {
        if (current[tag] === pkg.version) {
            already++;
            continue;
        }
        // Never down: a tag already on a newer version belongs to a release after this one
        // (two overlapping, unfinished releases), and moving it would serve older bits.
        if (current[tag] && lower(pkg.version, current[tag])) {
            console.log(`  ${tag}: ${current[tag]} kept, newer than ${pkg.version}  ${pkg.name}`);
            already++;
            continue;
        }
        console.log(`  ${tag}: ${current[tag] ?? '(none)'} -> ${pkg.version}  ${pkg.name}`);
        if (dry) { moved++; continue; }
        try {
            npm(['dist-tag', 'add', spec, tag]);
            moved++;
        } catch (err) {
            failed.push(`${spec} (${tag}): ${(err instanceof Error ? err.message : String(err)).split('\n')[0]}`);
        }
    }
}

console.log(`[align-dist-tags] ${moved} moved, ${already} already correct${dry ? ' (dry run)' : ''}.`);
if (failed.length) {
    console.error('[align-dist-tags] FAILED for:');
    for (const f of failed) console.error(`  ${f}`);
    process.exit(1);
}
