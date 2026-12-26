/**
 * A package that carries a number of its own: `@aparte/react-native`, experimental, on 0.x, and
 * `@aparte/kit-material`, which follows Angular Material.
 *
 * It leaves in the same job as the others and never with them: first, on a tag nobody installs,
 * and `latest` moves once the core it asks for is out.
 */
import { describe, expect, it } from 'vitest';
import { ALLOWED_MAJOR, OWN_NUMBERS, majorRefusal, offMajor, onTheirOwn, train } from '../publishable.mjs';
import { git, setVersions, tree, type Registry, type Versions } from './release-tree.js';

const M = ALLOWED_MAJOR;
const NATIVE = '@aparte/react-native';
const MATERIAL = '@aparte/kit-material';
const NEXT = { mode: 'pre', tag: 'next' };
const stable = `${M}.4.0`;
const served = (version: string, more: Record<string, string> = {}): Registry[string] => ({ versions: ['0.0.0', version], tags: { beta: version, latest: version, ...more } });
/** npm, with core and react on one version and the native package as given. */
const npm = (lockstep: string, native?: Registry[string]): Registry => ({ '@aparte/core': served(lockstep), '@aparte/react': served(lockstep), ...(native ? { [NATIVE]: native } : {}) });
const at = (lockstep: string, native: string): Versions => ({ core: lockstep, react: lockstep, 'react-native': native });
const EMPTY = { versions: ['0.0.0'], tags: { latest: '0.0.0' } };
const answers = (out: string): Record<string, string> => Object.fromEntries([...out.matchAll(/^(\w+)=(.*)$/gm)].map(([, key, value]) => [key!, value!.trim()]));
/** The release of `lockstep` is whole: every tag is on GitHub. */
const tagged = (root: string, ...tags: string[]): void => {
    for (const tag of tags) {
        git(root, 'tag', tag);
        git(root, 'push', '-q', 'origin', `refs/tags/${tag}`);
    }
};
const TRAIN = [`v${stable}`, `@aparte/core@${stable}`, `@aparte/react@${stable}`];

describe('its number', () => {
    const pkg = (version: string) => ({ name: NATIVE, version, dir: 'packages/wrappers/react-native' });

    it('may be 0.x, and nothing else, while the others stay on theirs', () => {
        expect(OWN_NUMBERS).toEqual({ [NATIVE]: 0, [MATERIAL]: 1 });
        expect(offMajor([pkg('0.1.0'), pkg('0.2.0-next.1')])).toEqual([]);
        expect(offMajor([pkg('1.0.0')])).toEqual([`${NATIVE}@1.0.0`]);
        expect(offMajor([{ name: '@aparte/core', version: '0.1.0', dir: 'packages/core' }])).toEqual(['@aparte/core@0.1.0']);
        expect(majorRefusal([`${NATIVE}@1.0.0`])).toContain('OWN_NUMBERS');
        expect(majorRefusal(['@aparte/core@3.0.0'])).not.toContain('OWN_NUMBERS');
    });

    it('is 1.x for the kit of Angular Material, while it is not out as much as after', () => {
        const kit = (version: string) => ({ name: MATERIAL, version, dir: 'packages/wrappers/kit-material' });
        expect(offMajor([kit('1.0.0-next.0'), kit('1.0.0'), kit('1.4.2')])).toEqual([]);
        // In the repository, and never released: no number yet, so none that is wrong.
        expect(offMajor([kit('0.0.0')])).toEqual([]);
        expect(offMajor([kit('2.0.0'), kit('0.1.0')])).toEqual([`${MATERIAL}@2.0.0`, `${MATERIAL}@0.1.0`]);
        const { root } = tree({ ...at(stable, '0.1.0'), 'kit-material': '1.0.0' }, null, npm(stable));
        expect(train(root).map(({ name }) => name)).toEqual(['@aparte/core', '@aparte/react']);
        expect(onTheirOwn(root).map(({ name }) => name).sort()).toEqual([MATERIAL, NATIVE]);
    });

    it('is out of the packages released together', () => {
        const { root } = tree(at(stable, '0.1.0'), null, npm(stable));
        expect(train(root).map(({ name }) => name)).toEqual(['@aparte/core', '@aparte/react']);
        expect(onTheirOwn(root).map(({ name }) => name)).toEqual([NATIVE]);
    });
});

describe('release-pending.mjs', () => {
    it('a push that changes its number alone releases it alone', () => {
        const t = tree(at(stable, '0.1.1'), null, npm(stable, served('0.1.0')), 'main', at(stable, '0.1.0'));
        tagged(t.root, ...TRAIN);
        const { code, out } = t.run('release-pending.mjs', [], { HAS_RELEASE: '1' });
        expect(answers(out)).toMatchObject({ publish: 'false', align: 'false', tags: 'false', notes: 'false', own: NATIVE, release: 'true' });
        expect(code).toBe(0);
    });

    it("a push that changes core's alone leaves it out", () => {
        const t = tree(at(stable, '0.1.0'), null, npm(`${M}.3.0`, EMPTY), 'main', at(`${M}.3.0`, '0.1.0'));
        expect(answers(t.run('release-pending.mjs').out)).toMatchObject({ publish: 'true', own: '', release: 'true' });
    });

    it('on npm under the waiting tag alone, it is not released yet', () => {
        const waiting = { versions: ['0.0.0', '0.1.0'], tags: { latest: '0.0.0', staged: '0.1.0' } };
        const t = tree(at(stable, '0.1.0'), null, npm(stable, waiting), 'main', at(stable, '0.0.0'));
        tagged(t.root, ...TRAIN, `${NATIVE}@0.1.0`);
        expect(answers(t.run('release-pending.mjs', [], { HAS_RELEASE: '1' }).out)).toMatchObject({ publish: 'false', own: NATIVE, release: 'true' });
    });

    it('whole, it is left alone; without its git tag, it is not whole', () => {
        const t = tree(at(stable, '0.1.0'), null, npm(stable, served('0.1.0')), 'main', at(stable, '0.0.0'));
        tagged(t.root, ...TRAIN);
        expect(answers(t.run('release-pending.mjs', [], { HAS_RELEASE: '1' }).out)).toMatchObject({ own: NATIVE });
        tagged(t.root, `${NATIVE}@0.1.0`);
        expect(answers(t.run('release-pending.mjs', [], { HAS_RELEASE: '1' }).out)).toMatchObject({ own: '', release: 'false' });
    });

    it('without its GitHub Release, it is not whole: a run that stopped there is finished by running it again', () => {
        const t = tree(at(stable, '0.1.0'), null, npm(stable, served('0.1.0')), 'main', at(stable, '0.0.0'));
        tagged(t.root, ...TRAIN, `${NATIVE}@0.1.0`);
        expect(answers(t.run('release-pending.mjs').out)).toMatchObject({ own: NATIVE });
    });

    it('waits for a core that is not out, which its real tag would ask for', () => {
        const t = tree(at(stable, '0.1.0'), null, npm(`${M}.3.0`, EMPTY), 'main', at(`${M}.3.0`, '0.0.0'));
        // Core's own run failed; this push changes the native number alone.
        setVersions(t.root, { 'react-native': '0.1.1' });
        git(t.root, 'commit', '-qam', 'native alone');
        const { code, out } = t.run('release-pending.mjs');
        expect(out).toContain(`::warning::${NATIVE}@0.1.1 waits`);
        expect(answers(out)).toMatchObject({ own: '', release: 'false' });
        expect(code).toBe(0);
    });

    it('left on the waiting tag, a later push says so, and releases nothing', () => {
        const waiting = { versions: ['0.0.0', '0.1.0'], tags: { latest: '0.0.0', staged: '0.1.0' } };
        const t = tree(at(stable, '0.1.0'), null, npm(stable, waiting), 'main', at(stable, '0.1.0'));
        tagged(t.root, ...TRAIN);
        const { out } = t.run('release-pending.mjs', [], { HAS_RELEASE: '1' });
        expect(out).toContain(`::warning::${NATIVE}@0.1.0 is not fully released`);
        expect(answers(out)).toMatchObject({ own: '', release: 'false' });
    });

    it('arrives in the repository at 0.0.0, which is no release', () => {
        const t = tree(at(stable, '0.0.0'), null, npm(stable), 'main', { core: stable, react: stable });
        tagged(t.root, ...TRAIN);
        expect(answers(t.run('release-pending.mjs', [], { HAS_RELEASE: '1' }).out)).toMatchObject({ own: '', release: 'false' });
    });

    it('goes with a pre-release of core, on `next`', () => {
        const t = tree(at(`${M}.0.0-next.1`, '0.1.0-next.0'), NEXT, npm(`${M}.0.0-next.0`, EMPTY), 'next', at(`${M}.0.0-next.0`, '0.0.0'));
        expect(answers(t.run('release-pending.mjs').out)).toMatchObject({ publish: 'true', own: NATIVE });
    });

    it('is refused on 1.x of its own by accident', () => {
        const { code, out } = tree(at(stable, '1.0.0'), null, npm(stable, served('0.1.0'))).run('release-pending.mjs');
        expect(out).toContain('OWN_NUMBERS');
        expect(code).toBe(1);
    });
});

describe('publish.mjs', () => {
    it('--own puts it on the waiting tag, and tags the commit', () => {
        const t = tree(at(stable, '0.1.0'), null, npm(stable, EMPTY));
        expect(t.run('publish.mjs', ['--own', NATIVE])).toMatchObject({ code: 0 });
        expect(t.calls()).toEqual([`pnpm publish --filter ${NATIVE} --access public --no-git-checks --tag staged`]);
        expect(git(t.root, 'tag', '--points-at', 'HEAD')).toBe(`${NATIVE}@0.1.0`);
        // Run again after a failure further on: npm is not asked twice.
        const again = tree(at(stable, '0.1.0'), null, npm(stable, served('0.1.0')));
        expect(again.run('publish.mjs', ['--own', NATIVE])).toMatchObject({ code: 0 });
        expect(again.calls()).toEqual([]);
        expect(git(again.root, 'tag', '--points-at', 'HEAD')).toBe(`${NATIVE}@0.1.0`);
    });

    it('--own refuses a package npm has never seen: its first version would be `latest`, whatever the tag', () => {
        const t = tree(at(stable, '0.1.0'), null, npm(stable));
        const { code, out } = t.run('publish.mjs', ['--own', NATIVE]);
        expect(out).toContain('Publish an empty 0.0.0 of it first');
        expect(code).toBe(1);
        expect(t.calls()).toEqual([]);
    });

    it('--own takes no other package', () => {
        const t = tree(at(stable, '0.1.0'), null, npm(stable, EMPTY));
        const { code, out } = t.run('publish.mjs', ['--own', '@aparte/core']);
        expect(out).toContain('@aparte/core has no number of its own');
        expect(code).not.toBe(0);
        expect(t.calls()).toEqual([]);
    });

    it('without --own, refuses while it is missing: `changeset publish` would put it on the tag of the others', () => {
        const t = tree(at(stable, '0.1.0'), null, npm(`${M}.3.0`, EMPTY));
        const { code, out } = t.run('publish.mjs');
        expect(out).toContain(`${NATIVE}@0.1.0 is not on npm, and it goes first`);
        expect(code).toBe(1);
        expect(t.calls()).toEqual([]);
        const after = tree(at(stable, '0.1.0'), null, npm(`${M}.3.0`, { versions: ['0.0.0', '0.1.0'], tags: { latest: '0.0.0', staged: '0.1.0' } }));
        expect(after.run('publish.mjs')).toMatchObject({ code: 0 });
        expect(after.calls()).toEqual(['pnpm changeset publish --tag beta']);
    });

    it('reads again what it has just sent, while npm answers from its cache, and sends nothing twice', () => {
        const sent = () => {
            const t = tree(at(stable, '0.1.0'), null, npm(`${M}.3.0`, { versions: ['0.0.0', '0.1.0'], tags: { latest: '0.0.0', staged: '0.1.0' } }));
            git(t.root, 'tag', `${NATIVE}@0.1.0`);
            return t;
        };
        const t = sent();
        const { code, out } = t.run('publish.mjs', [], { STALE_READS: '2' });
        expect(out).toContain('reading again in 60 s');
        expect(code).toBe(0);
        expect(t.calls()).toEqual(['pnpm changeset publish --tag beta']);

        const never = sent();
        expect(never.run('publish.mjs', [], { STALE_READS: '99' })).toMatchObject({ code: 1, out: expect.stringContaining(`${NATIVE}@0.1.0 is not on npm`) });
        expect(never.calls()).toEqual([]);
    });
});

describe('align-dist-tags.mjs', () => {
    const waiting = (version: string) => ({ versions: ['0.0.0', version], tags: { latest: '0.0.0', staged: version } });

    it('--own moves `latest`, and never `beta`, which was the line of the others', () => {
        const t = tree(at(stable, '0.1.0'), null, npm(stable, waiting('0.1.0')));
        expect(t.run('align-dist-tags.mjs', ['--own', NATIVE])).toMatchObject({ code: 0 });
        expect(t.calls()).toEqual([`npm dist-tag add ${NATIVE}@0.1.0 latest`]);
    });

    it('--own moves `next` alone in pre mode', () => {
        const t = tree(at(`${M}.0.0-next.1`, '0.1.0-next.0'), NEXT, npm(`${M}.0.0-next.1`, waiting('0.1.0-next.0')), 'next');
        expect(t.run('align-dist-tags.mjs', ['--own', NATIVE])).toMatchObject({ code: 0 });
        expect(t.calls()).toEqual([`npm dist-tag add ${NATIVE}@0.1.0-next.0 next`]);
    });

    it('without --own, does not touch it', () => {
        const t = tree(at(stable, '0.1.0'), null, npm(`${M}.3.0`, waiting('0.1.0')));
        t.run('align-dist-tags.mjs');
        expect(t.calls().filter((call) => call.includes(NATIVE))).toEqual([]);
    });
});
