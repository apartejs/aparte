/**
 * The numbers `pnpm version-packages` gives when core changes major, with the real changesets.
 *
 * A package whose peer range core leaves is raised by a major, whatever its own note says. For
 * `@aparte/react-native`, on 0.x, that was 1.0.0, and the command stopped there with every note
 * already consumed.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { ALLOWED_MAJOR } from '../publishable.mjs';
import { SCRIPTS, git } from './release-tree.js';

const REPO = resolve(SCRIPTS, '..');
const M = ALLOWED_MAJOR;
const NATIVE = 'packages/wrappers/react-native';
const MATERIAL = 'packages/wrappers/kit-material';

/**
 * The steps of the command that give the numbers, as `package.json` orders them. The two others
 * write the root changelog and the reference's dates, from files this small tree does not have.
 */
const STEPS = (JSON.parse(readFileSync(join(REPO, 'package.json'), 'utf8')).scripts['version-packages'] as string)
    .split('&&').map((step) => step.trim()).filter((step) => !/gen-root-changelog|since/.test(step));

const made: string[] = [];
afterEach(() => { for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true }); });

/** Core on `${M}.21.0`, a package released with it, and the two that have a number of their own. */
function repo(native = '0.0.0', material = '0.0.0') {
    const root = mkdtempSync(join(tmpdir(), 'aparte-numbers-'));
    made.push(root);
    const write = (file: string, text: string) => { mkdirSync(dirname(join(root, file)), { recursive: true }); writeFileSync(join(root, file), text); };
    const read = (file: string) => readFileSync(join(root, file), 'utf8');
    const version = (dir: string) => JSON.parse(read(`${dir}/package.json`)).version as string;
    const pkg = (dir: string, name: string, number: string, peer = true) => write(`${dir}/package.json`, `${JSON.stringify({
        name, version: number, ...(peer ? { peerDependencies: { '@aparte/core': `>=${M}.21.0 <${M + 1}.0.0` } } : {}),
    }, null, 2)}\n`);
    const note = (file: string, bumps: Record<string, string>) => write(`.changeset/${file}.md`, `---\n${Object.entries(bumps).map(([name, bump]) => `'${name}': ${bump}`).join('\n')}\n---\n\n${file}\n`);

    write('package.json', '{ "name": "tree", "private": true }\n');
    write('pnpm-workspace.yaml', "packages: ['packages/*', 'packages/wrappers/*']\n");
    // The repository's own settings; the changelog's writer by its address, this tree having no `node_modules`.
    const config = JSON.parse(readFileSync(join(REPO, '.changeset/config.json'), 'utf8'));
    write('.changeset/config.json', JSON.stringify({ ...config, changelog: join(REPO, 'node_modules', config.changelog) }));
    cpSync(SCRIPTS, join(root, 'scripts'), { recursive: true, filter: (file) => !file.includes('__tests__') });
    const major = join(root, 'scripts/publishable.mjs');
    writeFileSync(major, readFileSync(major, 'utf8').replace(`ALLOWED_MAJOR = ${M}`, `ALLOWED_MAJOR = ${M + 1}`));
    pkg('packages/core', '@aparte/core', `${M}.21.0`, false);
    pkg('packages/react', '@aparte/react', `${M}.21.0`);
    pkg(NATIVE, '@aparte/react-native', native);
    pkg(MATERIAL, '@aparte/kit-material', material);
    git(root, 'init', '-q', '-b', 'next');
    git(root, 'config', 'user.name', 'test');
    git(root, 'config', 'user.email', 'test@example.com');
    const commit = () => { git(root, 'add', '.changeset', 'packages'); git(root, 'commit', '-qm', 'state'); };

    const run = (step: string) => {
        const [command, ...args] = step.split(' ');
        const result = spawnSync(process.execPath, command === 'changeset' ? [join(REPO, 'node_modules/@changesets/cli/bin.js'), ...args] : args, { cwd: root, encoding: 'utf8', windowsHide: true });
        return { code: result.status, out: result.stdout + result.stderr };
    };
    /** `pnpm version-packages`, then the commit it ends in. */
    const number = () => {
        for (const step of STEPS) expect(run(step), step).toMatchObject({ code: 0 });
        commit();
    };
    return { run, number, note, commit, read, version };
}

// Changesets starts anew for each step, a second or two each.
describe('pnpm version-packages, on a new major of core', { timeout: 120_000 }, () => {
    it('gives the two that were never released their first number', () => {
        const t = repo();
        t.note('first', { '@aparte/core': 'major', '@aparte/react-native': 'minor', '@aparte/kit-material': 'major' });
        t.commit();
        t.number();
        expect([t.version('packages/core'), t.version('packages/react'), t.version(MATERIAL), t.version(NATIVE)]).toEqual([`${M + 1}.0.0`, `${M + 1}.0.0`, '1.0.0', '0.1.0']);
        expect(t.read(`${NATIVE}/CHANGELOG.md`)).toContain('\n## 0.1.0\n');
        expect(t.read(`${NATIVE}/CHANGELOG.md`)).not.toContain('1.0.0\n');
        expect(t.read(`${NATIVE}/package.json`)).toContain(`"@aparte/core": ">=${M + 1}.0.0 <${M + 2}.0.0"`);
    });

    it('takes the next minor of a 0.x that is out, with or without a note of its own', () => {
        const t = repo('0.3.1', '1.2.0');
        t.note('core-alone', { '@aparte/core': 'major' });
        t.commit();
        for (const step of STEPS.slice(0, -1)) expect(t.run(step), step).toMatchObject({ code: 0 });
        expect(t.version(NATIVE)).toBe('0.4.0');
        // Not on 0.x: a kit that asks for another core is a new major, and that is raised by hand.
        expect(t.version(MATERIAL)).toBe('2.0.0');
        expect(t.run(STEPS.at(-1)!)).toMatchObject({ code: 1, out: expect.stringContaining('@aparte/kit-material@2.0.0') });
    });

    it('holds from the first pre-release to the release', () => {
        const t = repo();
        t.commit();
        expect(t.run('changeset pre enter next')).toMatchObject({ code: 0 });
        t.note('first', { '@aparte/core': 'major', '@aparte/react-native': 'minor', '@aparte/kit-material': 'major' });
        t.commit();
        t.number();
        expect([t.version('packages/core'), t.version(NATIVE), t.version(MATERIAL)]).toEqual([`${M + 1}.0.0-next.0`, '0.1.0-next.0', '1.0.0-next.0']);
        t.note('second', { '@aparte/core': 'major', '@aparte/react-native': 'patch' });
        t.commit();
        t.number();
        expect([t.version('packages/core'), t.version(NATIVE)]).toEqual([`${M + 1}.0.0-next.1`, '0.1.0-next.1']);
        expect(t.run('changeset pre exit')).toMatchObject({ code: 0 });
        t.number();
        expect([t.version('packages/core'), t.version(NATIVE), t.version(MATERIAL)]).toEqual([`${M + 1}.0.0`, '0.1.0', '1.0.0']);
    });
});
