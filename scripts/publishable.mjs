/*
 * Every publishable package in the workspace — `packages/**`, not private, named and
 * versioned — read from the manifests on disk, how two of their versions compare, the one
 * major they may carry, and the dist-tags this branch may move. One source for the release
 * scripts that need them (`publish`, `align-dist-tags`, `release-pending`, `tag-release`,
 * `check-major`, `prerelease-checks`), so they cannot disagree.
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';

/** @returns {{ name: string, version: string, dir: string }[]} `dir` relative to `root`, with `/`. */
export function publishable(root) {
    const found = [];
    const walk = (dir, depth) => {
        if (depth > 3) return;
        for (const entry of readdirSync(dir)) {
            if (entry === 'node_modules' || entry === 'dist') continue;
            const full = join(dir, entry);
            const manifest = join(full, 'package.json');
            if (existsSync(manifest)) {
                const pkg = JSON.parse(readFileSync(manifest, 'utf8'));
                if (pkg.name && !pkg.private && pkg.version) found.push({ ...pkg, dir: relative(root, full).split('\\').join('/') });
            }
            try { walk(full, depth + 1); } catch { /* not a directory */ }
        }
    };
    walk(join(root, 'packages'), 0);
    return found;
}

function parse(version) {
    const m = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/.exec(version);
    if (!m) throw new Error(`not a version: ${version}`);
    return { core: [Number(m[1]), Number(m[2]), Number(m[3])], pre: m[4] ?? null };
}

/**
 * The major every publishable version carries: 1 since the 1.0.0 release, which raised it
 * here on purpose, in its own version PR, and 2.0 will do the same. A `major` changeset
 * would otherwise publish the next major with nothing to stop it, and changesets has
 * proposed a major unasked before (1.0.0, up to 0.5.0: a peer range left behind). A version
 * on npm cannot be taken back.
 */
export const ALLOWED_MAJOR = 1;

/**
 * The packages that carry a number of their own, and the major each may carry. They stand outside
 * the `fixed` group of `.changeset/config.json`: a fix of one publishes neither core nor the
 * others, and a release of core does not publish it. `@aparte/react-native` is experimental, on 0.x;
 * `@aparte/kit-material` follows Angular Material, whose releases are not ours.
 */
export const OWN_NUMBERS = { '@aparte/react-native': 0, '@aparte/kit-material': 1 };

/** The packages released together, on core's number: {@link publishable} without the others. */
export const train = (root) => publishable(root).filter(({ name }) => !(name in OWN_NUMBERS));

/** The ones of {@link OWN_NUMBERS} that are in the tree. */
export const onTheirOwn = (root) => publishable(root).filter(({ name }) => name in OWN_NUMBERS);

/** The packages named after `--own` on a command line, or `null` without it. A name that is not one of them stops the script. */
export function askedByName(root, argv = process.argv) {
    const at = argv.indexOf('--own');
    if (at < 0) return null;
    const known = onTheirOwn(root);
    return argv.slice(at + 1).filter((word) => !word.startsWith('--')).map((name) => {
        const pkg = known.find((one) => one.name === name);
        if (!pkg) throw new Error(`${name} has no number of its own: OWN_NUMBERS in scripts/publishable.mjs`);
        return pkg;
    });
}

/**
 * The dist-tags a stable release from this branch moves, the one `changeset publish` is given
 * first. A maintenance branch (`1.x`, once 2.0 is out) edits this line to `['previous']`:
 * its patches must not take `latest` back.
 */
export const STABLE_TAGS = ['beta', 'latest'];

/**
 * The dist-tags this branch owns. In changesets' pre mode (`next`) that is the pre tag and
 * nothing else; out of it, {@link STABLE_TAGS}. Written in the branch, never guessed from its name.
 */
export function channelTags(root) {
    const file = join(root, '.changeset/pre.json');
    const pre = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null;
    if (pre?.mode !== 'pre') return STABLE_TAGS;
    if (['latest', 'beta', 'previous', 'alpha'].includes(pre.tag)) throw new Error(`.changeset/pre.json: "${pre.tag}" is taken, by stable releases or by old pins: a pre-release needs a tag of its own.`);
    return [pre.tag];
}

/** Whether this branch is in pre mode: its tag comes from `pre.json`. */
export const inPreMode = (root) => channelTags(root) !== STABLE_TAGS;

/** The branches a release leaves from. */
export const RELEASE_BRANCHES = ['main', 'next', '1.x'];

/**
 * Why `packages` must not go out from `branch`, or `null`. The version and the channel have to
 * agree: a pre-release never reaches `latest`, a stable version never lands on `next`. And the
 * channel has to be the branch's own, which a merge can break: `next` publishes no stable version,
 * not even after `changeset pre exit`; the other two publish no pre-release; `1.x` does not hold
 * the tags of `main`, nor `main` those of `1.x`.
 */
export function channelRefusal(root, packages, branch) {
    const pre = inPreMode(root);
    const wrong = packages.find((pkg) => pkg.version.includes('-') !== pre);
    if (wrong) return `${wrong.name}@${wrong.version}: a ${pre ? 'stable version' : 'prerelease'} never goes on ${channelTags(root).join('/')}`;
    if (branch === 'next' && !pre) return 'next publishes pre-releases only: a stable version is released from main, by a pull request into it';
    if (pre && branch && branch !== 'next') return `pre mode is for \`next\` alone, and this is \`${branch}\`: run \`changeset pre exit\``;
    if (branch === 'main' && !channelTags(root).includes('latest')) return 'main has to move `latest`: STABLE_TAGS in scripts/publishable.mjs is the one of a maintenance branch';
    if (branch === '1.x' && channelTags(root).includes('latest')) return '1.x would take `latest` back from the newer major: set STABLE_TAGS to `previous` in scripts/publishable.mjs';
    return null;
}

/**
 * The tags to bring level with a release of a package whose tags are `current`: the channel's,
 * and `next` once a stable release passes it (2.0.0 after 2.0.0-next.4), so `@next` never
 * serves less than `latest`. A `next` that does not exist is not created.
 */
export function tagsToAlign(root, current) {
    const tags = channelTags(root);
    return tags.includes('latest') && current.next ? [...tags, 'next'] : tags;
}

/** The same, for a package of {@link OWN_NUMBERS}: `beta` was the line of the others, never one of its. */
export const ownTagsToAlign = (root, current) => tagsToAlign(root, current).filter((tag) => tag !== 'beta');

/**
 * The packages whose version is off {@link ALLOWED_MAJOR}, or off their own, as `name@version`; empty
 * when none is. A package of {@link OWN_NUMBERS} that was never released is at 0.0.0, which is no number yet.
 */
export function offMajor(packages) {
    return packages.filter((pkg) => !(pkg.name in OWN_NUMBERS && pkg.version === '0.0.0') && parse(pkg.version).core[0] !== (OWN_NUMBERS[pkg.name] ?? ALLOWED_MAJOR)).map((pkg) => `${pkg.name}@${pkg.version}`);
}

/** The refusal the three callers print, so they say the same thing. */
export function majorRefusal(off) {
    return `${off.length} package(s) off major ${ALLOWED_MAJOR}: ${off.slice(0, 5).join(', ')}${off.length > 5 ? ', …' : ''}.\n`
        + `    A new major is never published by accident: if this IS the v${ALLOWED_MAJOR + 1} release, raise\n`
        + '    ALLOWED_MAJOR in scripts/publishable.mjs in the same PR; otherwise look for a `major` changeset.'
        + Object.entries(OWN_NUMBERS).filter(([name]) => off.some((one) => one.startsWith(`${name}@`)))
            .map(([name, major]) => `\n    ${name} has a number of its own, ${major}.x: OWN_NUMBERS in the same file.`).join('');
}

/** Whether version `a` is lower than `b` — `1.0.0-rc.1` < `1.0.0-rc.2` < `1.0.0`. */
export function lower(a, b) {
    const [x, y] = [parse(a), parse(b)];
    for (let i = 0; i < 3; i++) if (x.core[i] !== y.core[i]) return x.core[i] < y.core[i];
    if (x.pre === y.pre) return false;
    if (x.pre === null) return false;
    if (y.pre === null) return true;
    return x.pre.localeCompare(y.pre, 'en', { numeric: true }) < 0;
}
