/**
 * The release channel: which dist-tags a branch may move.
 *
 * It is written in the branch — changesets' `pre.json`, and `STABLE_TAGS` — and every step
 * of a release reads it there. These run the real scripts in a temp tree, with `npm`, `pnpm`
 * and the network replaced: what they check is what npm would have been asked to do, and
 * the one thing it must never be asked is to put a pre-release on `latest`.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { ALLOWED_MAJOR, STABLE_TAGS, channelTags } from '../publishable.mjs';
import { SCRIPTS, git, temp, tree, writePre, type Registry } from './release-tree.js';

const M = ALLOWED_MAJOR;

const both = (entry: Registry[string]): Registry => ({ '@aparte/core': entry, '@aparte/react': entry });
const NEXT = { mode: 'pre', tag: 'next' };
const beta1 = `${M}.0.0-next.1`;
const stable = `${M}.4.0`;
const older = `${M}.3.0`;
const old = both({ versions: [older], tags: { beta: older, latest: older } });

describe('the channel a branch releases on', () => {
    it.each([
        ['no pre.json', null, ['beta', 'latest']],
        ['pre mode', NEXT, ['next']],
        ['pre mode, left', { mode: 'exit', tag: 'next' }, ['beta', 'latest']],
    ])('%s', (_name, pre, tags) => {
        const root = temp();
        writePre(root, pre);
        expect(channelTags(root)).toEqual(tags);
        if (tags.length > 1) expect(channelTags(root)).toBe(STABLE_TAGS);
    });

    it.each(['latest', 'beta', 'previous', 'alpha'])('pre mode cannot take %s for its tag', (tag) => {
        const root = temp();
        writePre(root, { mode: 'pre', tag });
        expect(() => channelTags(root)).toThrow(`"${tag}" is taken`);
    });
});

describe('publish.mjs', () => {
    it('names the stable tag, which changesets would otherwise take for `latest`', () => {
        const t = tree(stable, null, old);
        expect(t.run('publish.mjs')).toMatchObject({ code: 0 });
        expect(t.calls()).toEqual(['pnpm changeset publish --tag beta']);
    });

    it('names none in pre mode, which refuses one', () => {
        const t = tree(beta1, NEXT, old, 'next');
        expect(t.run('publish.mjs')).toMatchObject({ code: 0 });
        expect(t.calls()).toEqual(['pnpm changeset publish']);
    });

    it('publishes no pre-release on a stable channel', () => {
        const t = tree(beta1, { mode: 'exit', tag: 'next' }, old);
        const { code, out } = t.run('publish.mjs');
        expect(out).toContain('a prerelease never goes on beta/latest');
        expect(code).toBe(1);
        expect(t.calls()).toEqual([]);
    });

    it('publishes no stable version from `next`', () => {
        const t = tree(stable, null, old, 'next');
        const { code, out } = t.run('publish.mjs');
        expect(out).toContain('next publishes pre-releases only');
        expect(code).toBe(1);
        expect(t.calls()).toEqual([]);
    });

    it('publishes nothing from `1.x` while it still holds the tags of main', () => {
        const t = tree(stable, null, old, '1.x');
        const { code, out } = t.run('publish.mjs');
        expect(out).toContain('1.x would take `latest` back');
        expect(code).toBe(1);
        expect(t.calls()).toEqual([]);

        const file = join(t.root, 'scripts/publishable.mjs');
        writeFileSync(file, readFileSync(file, 'utf8').replace("STABLE_TAGS = ['beta', 'latest']", "STABLE_TAGS = ['previous']"));
        expect(t.run('publish.mjs')).toMatchObject({ code: 0 });
        expect(t.calls()).toEqual(['pnpm changeset publish --tag previous']);
    });

    it.each(['main', '1.x'])('publishes no pre-release from `%s`, even in pre mode', (branch) => {
        const t = tree(beta1, NEXT, old, branch);
        for (const script of ['publish.mjs', 'release-pending.mjs']) {
            const { code, out } = t.run(script);
            expect(out).toContain('pre mode is for `next` alone');
            expect(out).not.toContain('release=true');
            expect(code).toBe(1);
        }
        expect(t.calls()).toEqual([]);
    });

    it('publishes nothing from main with the tags of a maintenance branch', () => {
        const t = tree(stable, null, old);
        const file = join(t.root, 'scripts/publishable.mjs');
        writeFileSync(file, readFileSync(file, 'utf8').replace("STABLE_TAGS = ['beta', 'latest']", "STABLE_TAGS = ['previous']"));
        const { code, out } = t.run('publish.mjs');
        expect(out).toContain('main has to move `latest`');
        expect(code).toBe(1);
        expect(t.calls()).toEqual([]);
    });

    it('publishes nothing from another branch, nor from no branch at all', () => {
        const t = tree(stable, null, old, 'feat/x');
        expect(t.run('publish.mjs')).toMatchObject({ code: 1, out: expect.stringContaining('on `feat/x`') });
        git(t.root, 'checkout', '-q', '--detach');
        expect(t.run('publish.mjs')).toMatchObject({ code: 1, out: expect.stringContaining('on `HEAD`') });
        expect(t.calls()).toEqual([]);
    });

    // npm puts `latest` on the first version of a package whatever the tag, and changesets
    // sends every version there until a regular one exists.
    it.each([
        ['npm has never seen', { '@aparte/core': old['@aparte/core']! }],
        ['has only pre-releases', { ...old, '@aparte/react': { versions: [`${M}.0.0-next.0`], tags: { latest: `${M}.0.0-next.0` } } }],
    ])('publishes no pre-release of a package that %s', (_name, npm) => {
        const t = tree(beta1, NEXT, npm, 'next');
        const { code, out } = t.run('publish.mjs');
        expect(out).toContain('@aparte/react has no regular version on npm');
        expect(out).not.toContain('@aparte/core');
        expect(code).toBe(1);
        expect(t.calls()).toEqual([]);
    });
});

describe('align-dist-tags.mjs', () => {
    it('never puts a pre-release on a stable tag, even run by hand', () => {
        const t = tree(beta1, null, old);
        const { code, out } = t.run('align-dist-tags.mjs', ['--dry']);
        expect(out).toContain('a prerelease never goes on beta/latest');
        expect(code).toBe(1);
    });

    it('moves `next` alone in pre mode', () => {
        const t = tree(beta1, NEXT, both({ versions: [older, beta1], tags: { beta: older, latest: older, next: `${M}.0.0-next.0` } }), 'next');
        expect(t.run('align-dist-tags.mjs')).toMatchObject({ code: 0 });
        expect(t.calls()).toEqual([`npm dist-tag add @aparte/core@${beta1} next`, `npm dist-tag add @aparte/react@${beta1} next`]);
    });

    it('leaves `next` where it is when it is ahead of the stable release, and creates none', () => {
        const ahead = { versions: [older, stable], tags: { beta: stable, latest: older, next: `${M + 1}.0.0-next.3` } };
        const none = { versions: [older, stable], tags: { beta: stable, latest: older } };
        const t = tree(stable, null, { '@aparte/core': ahead, '@aparte/react': none });
        expect(t.run('align-dist-tags.mjs')).toMatchObject({ code: 0 });
        expect(t.calls()).toEqual([`npm dist-tag add @aparte/core@${stable} latest`, `npm dist-tag add @aparte/react@${stable} latest`]);
    });

    it('brings `next` along once the stable release passes it', () => {
        const t = tree(stable, null, both({ versions: [stable], tags: { beta: stable, latest: stable, next: `${stable}-next.5` } }));
        expect(t.run('release-pending.mjs').out).toContain('align=true');
        expect(t.run('align-dist-tags.mjs')).toMatchObject({ code: 0 });
        expect(t.calls()).toEqual([`npm dist-tag add @aparte/core@${stable} next`, `npm dist-tag add @aparte/react@${stable} next`]);
    });
});

describe('move-latest.mjs', () => {
    const bad = `${M + 1}.0.0`;
    const back = both({ versions: [stable, bad], tags: { beta: bad, latest: bad, previous: stable } });

    it('takes `latest` and `beta` back, and touches no other tag', () => {
        const t = tree(bad, null, back);
        expect(t.run('move-latest.mjs', ['--to', stable])).toMatchObject({ code: 0 });
        expect(t.calls()).toEqual(['core', 'react'].flatMap((name) => ['latest', 'beta'].map((tag) => `npm dist-tag add @aparte/${name}@${stable} ${tag}`)));
    });

    it('says what it would move with --dry, and moves nothing', () => {
        const t = tree(bad, null, back);
        const { out } = t.run('move-latest.mjs', ['--to', stable, '--dry']);
        // Minutes go by before the first line about a tag: it says what it is doing.
        expect(out).toMatch(/^\[move-latest\] reading 2 packages on npm/);
        expect(out).toContain(`latest: ${bad} -> ${stable}  @aparte/core`);
        expect(t.calls()).toEqual([]);
    });

    it('names a package that has no such version, and leaves it', () => {
        const t = tree(bad, null, { ...back, '@aparte/react': { versions: [bad], tags: { latest: bad } } });
        const { code, out } = t.run('move-latest.mjs', ['--to', stable]);
        expect(out).toContain(`@aparte/react stays on ${bad}: it has no ${stable}`);
        expect(code).toBe(0);
        expect(t.calls().every((call) => call.includes('@aparte/core@'))).toBe(true);
    });

    it.each([
        ['a prerelease', `${bad}-next.1`, 'is a prerelease'],
        ['what is no version', 'latest', 'is not a version'],
        ['a version nobody released', `${M}.99.0`, 'no package was released as'],
    ])('refuses %s', (_name, to, why) => {
        const t = tree(bad, null, back);
        const { code, out } = t.run('move-latest.mjs', ['--to', to]);
        expect(out).toContain(why);
        expect(code).toBe(1);
        expect(t.calls()).toEqual([]);
    });

    it('moves nothing when npm answers for half of the packages', () => {
        const t = tree(bad, null, { '@aparte/core': back['@aparte/core']! });
        const { code, out } = t.run('move-latest.mjs', ['--to', stable]);
        expect(out).toContain('npm did not answer for @aparte/react');
        expect(code).toBe(1);
        expect(t.calls()).toEqual([]);
    });
});

describe('release-pending.mjs', () => {
    it('releases a stable version from main', () => {
        const { code, out } = tree(stable, null, old).run('release-pending.mjs');
        expect(out).toContain('publish=true');
        expect(out).toContain('release=true');
        expect(code).toBe(0);
    });

    it('releases a pre-release from `next`, whatever the stable line serves', () => {
        const { code, out } = tree(beta1, NEXT, both({ versions: [older], tags: { beta: older, latest: older, next: `${M}.0.0-next.0` } }), 'next').run('release-pending.mjs');
        expect(out).toContain('release=true');
        expect(code).toBe(0);
    });

    it('refuses a stable version on `next`', () => {
        const { code, out } = tree(stable, { mode: 'exit', tag: 'next' }, old, 'next').run('release-pending.mjs');
        expect(out).toContain('::error::next publishes pre-releases only');
        expect(out).not.toContain('release=true');
        expect(code).toBe(1);
    });

    it('has nothing to do on `next` for a stable release main already made', () => {
        const done = both({ versions: [stable], tags: { beta: stable, latest: stable } });
        const t = tree(stable, null, done, 'next');
        for (const tag of [`v${stable}`, `@aparte/core@${stable}`, `@aparte/react@${stable}`]) {
            git(t.root, 'tag', tag);
            git(t.root, 'push', '-q', 'origin', `refs/tags/${tag}`);
        }
        const { code, out } = t.run('release-pending.mjs', [], { HAS_RELEASE: '1' });
        expect(out).toContain('release=false');
        expect(code).toBe(0);
    });

    it('waits, in pre mode, for the first version commit', () => {
        const { code, out } = tree(stable, NEXT, both({ versions: [stable], tags: { beta: stable, latest: stable } }), 'next').run('release-pending.mjs');
        expect(out).toContain('release=false');
        expect(out).not.toContain('=true');
        expect(code).toBe(0);
    });

    it('refuses a version below the one its channel serves', () => {
        const { code, out } = tree(older, null, both({ versions: [stable], tags: { beta: stable, latest: stable } })).run('release-pending.mjs');
        expect(out).toContain(`${older} is below the ${stable} npm serves as beta`);
        expect(code).toBe(1);
    });
});

describe('every path to npm goes through the channel', () => {
    it('the release script and the release job run publish.mjs, and nothing else publishes', () => {
        const root = resolve(SCRIPTS, '..');
        const release = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).scripts.release as string;
        const commands = readFileSync(join(root, '.github/workflows/ci.yml'), 'utf8').split('\n').filter((line) => !line.trim().startsWith('#')).join('\n');
        for (const text of [release, commands]) {
            expect(text).toContain('node scripts/publish.mjs');
            expect(text).not.toMatch(/changeset publish|npm publish/);
        }
    });
});
