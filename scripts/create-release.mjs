#!/usr/bin/env node
/*
 * Creates the GitHub Release for a release tag, its body the matching section of the root
 * CHANGELOG. Run by `release-notes.yml` (a maintainer's tag push) and by `ci.yml`'s
 * `release` job, whose own tag pushes trigger no workflow. A Release that exists already is
 * left as it is, and a version older than the newest Release is not marked "Latest".
 *
 * Usage: TAG=v<version> GH_TOKEN=<token> node scripts/create-release.mjs
 *        GH_TOKEN=<token> node scripts/create-release.mjs --own <name…>   the packages with a number
 *                                                                         of their own, never "Latest"
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { askedByName, lower } from './publishable.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const run = (cmd, args) => execFileSync(cmd, args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });

const repo = process.env.GITHUB_REPOSITORY || 'apartejs/aparte';

/** Create the Release of `tag`, once. `badge`: whether it may be the repository's "Latest". */
function release({ tag, version, title, notes, badge }) {
    try {
        run('gh', ['release', 'view', tag, '--repo', repo]);
        console.log(`The Release ${tag} exists already.`);
        return;
    } catch { /* not created yet */ }

    // The Releases API refuses a body over 125000 characters with an HTTP 422, which is how the
    // 0.8.0 Release failed to exist: its section was 416 KB, because the aggregate repeated every
    // shared changeset once per package in the lockstep group. That is fixed at the source (see
    // `buildSection` in gen-root-changelog.mjs, now grouped by change), and this is the belt: a
    // release that grows past the ceiling anyway gets a truncated body and a link, never a
    // missing Release. Truncation happens on a line boundary so the body cannot end mid-fence.
    const LIMIT = 120000;
    console.log(`notes: ${notes.length} characters, ${notes.split('\n').length} lines`);
    if (notes.length > LIMIT) {
        console.log(`::warning::release notes are ${notes.length} characters (>${LIMIT}) — truncating`);
        notes = notes.slice(0, notes.lastIndexOf('\n', LIMIT));
        const server = process.env.GITHUB_SERVER_URL || 'https://github.com';
        notes += `\n\n---\n\n_These notes were truncated at ${LIMIT} characters (the GitHub Releases limit\n`
            + `is 125000). The full section is in [CHANGELOG.md](${server}/${repo}/blob/${tag}/CHANGELOG.md)._\n`;
    }
    const file = join(mkdtempSync(join(tmpdir(), 'release-notes-')), 'notes.md');
    writeFileSync(file, notes);

    const args = ['release', 'create', tag, '--repo', repo, '--title', title, '--notes-file', file, '--verify-tag'];
    // Anything with a hyphen in its version is a prerelease (-alpha.N, -rc.N): marked so it
    // never shows up as "Latest" on the repo home.
    if (version.includes('-')) args.push('--prerelease');
    // A release finished late (a failed run re-run after a newer one shipped) must not take
    // the "Latest" badge from the newer Release.
    let newest = null;
    if (badge) try { newest = run('gh', ['release', 'view', '--repo', repo, '--json', 'tagName', '--jq', '.tagName']).trim(); } catch { /* none yet */ }
    if (!badge || (newest && /^v\d/.test(newest) && lower(version, newest.slice(1)))) args.push('--latest=false');

    run('gh', args);
    console.log(`Created the Release ${tag}${newest && args.includes('--latest=false') ? ` (not Latest: ${newest} is newer)` : ''}.`);
}

const own = askedByName(root);
if (own) {
    // The notes of a package with a number of its own are in its own CHANGELOG, not in the root's.
    for (const { name, version, dir } of own) {
        const section = readFileSync(join(root, dir, 'CHANGELOG.md'), 'utf8').split(/^## /m).find((one) => one.split('\n')[0].trim() === version);
        if (!section) {
            console.log(`::error::${dir}/CHANGELOG.md has no section for ${version}.`);
            process.exit(1);
        }
        release({ tag: `${name}@${version}`, version, title: `${name} ${version}`, notes: section.slice(section.indexOf('\n') + 1).trim(), badge: false });
    }
    process.exit(0);
}

const tag = process.env.TAG ?? '';
if (!/^v\d+\.\d+\.\d+/.test(tag)) {
    console.log(`::error::TAG must be a release tag (v<version>), not "${tag}".`);
    process.exit(1);
}
const version = tag.slice(1);
release({ tag, version, title: `aparté ${version}`, notes: run(process.execPath, [join(root, 'scripts/gen-root-changelog.mjs'), '--section', version]), badge: true });
