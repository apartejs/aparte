/**
 * Bringing a 1.x release into `next`, on a real repository with two branches.
 *
 * Merged by git alone, the two lines conflict on every manifest and every changelog (97 files
 * the day it was measured), so the script has rules for those files, and for those only: what
 * a person wrote is never merged by a rule. `next` is seen in its two states: not versioned
 * yet, when it still carries the numbers of `main`, and after its first pre-release.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRIPTS = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const DATA = 'apps/docs/src/data';
const RANGE_1 = '>=1.21.0 <2.0.0';
const NEXT = '2.0.0-next.0';

const made: string[] = [];
afterEach(() => {
    for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true });
});

/** What a changelog holds, one section per version. */
const log = (title: string, ...versions: string[]) => `# ${title}\n\n${versions.map((v) => `## ${v}\n\n- what ${v} did\n`).join('\n')}`;
const headings = (text: string) => [...text.matchAll(/^## (\S+)/gm)].map((m) => m[1]);
const json = (value: unknown) => `${JSON.stringify(value, null, 2)}\n`;

function repo() {
    const root = mkdtempSync(join(tmpdir(), 'aparte-merge-main-'));
    made.push(root);
    const git = (...args: string[]) => execFileSync('git', args, { cwd: root, encoding: 'utf8', windowsHide: true, maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'pipe'] }).trim();
    const write = (file: string, text: string) => {
        mkdirSync(dirname(join(root, file)), { recursive: true });
        writeFileSync(join(root, file), text);
    };
    const read = (file: string) => readFileSync(join(root, file), 'utf8');
    const commit = (message: string) => { git('add', '-A'); git('commit', '-qm', message); };
    /** A version commit: numbers, ranges and changelogs, as `pnpm version-packages` writes them. */
    const release = (version: string, history: string[], range: string, since: Record<string, string[]>) => {
        write('packages/core/package.json', json({ name: '@aparte/core', version, main: 'index.js' }));
        write('packages/react/package.json', json({ name: '@aparte/react', version, peerDependencies: { '@aparte/core': range, react: '>=18' } }));
        write('apps/docs/package.json', json({ name: '@aparte-workspace/docs', version, private: true }));
        write('CHANGELOG.md', `${log('aparté — release notes', ...history)}${'- a line of an old release\n'.repeat(60_000)}`);
        write('packages/core/CHANGELOG.md', log('@aparte/core', ...history));
        write(`${DATA}/since.json`, json({ names: since }));
        commit(`version ${version}`);
    };
    const run = (...args: string[]) => {
        const result = spawnSync(process.execPath, [join(root, 'scripts/merge-main.mjs'), ...args], { cwd: root, encoding: 'utf8', windowsHide: true });
        return { code: result.status, out: result.stdout + result.stderr };
    };

    git('init', '-q', '-b', 'main');
    git('config', 'user.name', 'test');
    git('config', 'user.email', 'test@example.com');
    mkdirSync(join(root, 'scripts'));
    for (const file of ['merge-main.mjs', 'since-lib.mjs', 'publishable.mjs']) {
        if (existsSync(join(SCRIPTS, file))) cpSync(join(SCRIPTS, file), join(root, 'scripts', file));
    }
    write('.gitattributes', '* text=auto eol=lf\n');
    write('package.json', json({ name: '@aparte-workspace/source', version: '0.0.0' }));
    write('.changeset/README.md', '# Changesets\n');
    write('packages/core/index.js', 'one\n\n\n\n\ntwo\n\n\n\n\nthree\n');
    write(`${DATA}/size-budget.json`, json({ core: 1000 }));
    write(`${DATA}/test-counts.json`, json({ tests: 10 }));
    write(`${DATA}/lastmod.json`, json({ '/a/': '2026-12-01', '/b/': '2026-12-01', '/gone/': '2026-12-01' }));
    release('1.21.0', ['1.21.0', '1.20.0'], RANGE_1, { '1.20': ['/x/old'], '1.21': ['/x/new'] });
    git('branch', 'next');
    return { root, git, write, read, commit, release, run };
}

/** `main` ships 1.21.1: a fix, its numbers, and the files it regenerates. */
function ship1211(r: ReturnType<typeof repo>) {
    r.git('switch', '-q', 'main');
    r.write('packages/core/index.js', 'ONE\n\n\n\n\ntwo\n\n\n\n\nthree\n');
    r.write(`${DATA}/size-budget.json`, json({ core: 1100 }));
    r.write(`${DATA}/test-counts.json`, json({ tests: 11 }));
    r.write(`${DATA}/lastmod.json`, json({ '/a/': '2026-12-20', '/b/': '2026-12-02', '/gone/': '2026-12-01' }));
    r.release('1.21.1', ['1.21.1', '1.21.0', '1.20.0'], '>=1.21.1 <2.0.0', { '1.20': ['/x/old'], '1.21': ['/x/new'], '1.21.1': ['/x/late'] });
    r.git('switch', '-q', 'next');
}

/** `next` has changed code of its own, and the same generated files. */
function workOnNext(r: ReturnType<typeof repo>) {
    r.git('switch', '-q', 'next');
    r.write('packages/core/index.js', 'one\n\n\n\n\ntwo\n\n\n\n\nTHREE\n');
    r.write(`${DATA}/size-budget.json`, json({ core: 900 }));
    r.write(`${DATA}/test-counts.json`, json({ tests: 12 }));
    r.write(`${DATA}/lastmod.json`, json({ '/a/': '2026-12-10', '/b/': '2026-12-22', '/c/': '2026-12-22' }));
    r.commit('work on next');
}

const version = (r: ReturnType<typeof repo>, name: string) => JSON.parse(r.read(`packages/${name}/package.json`)).version;
const parents = (r: ReturnType<typeof repo>) => r.git('log', '-1', '--format=%P').split(' ');

function expectBothCodes(r: ReturnType<typeof repo>) {
    expect(r.read('packages/core/index.js')).toBe('ONE\n\n\n\n\ntwo\n\n\n\n\nTHREE\n');
    expect(r.git('status', '--porcelain')).toBe('');
    // A merge commit whose history holds main's: that is what keeps the next one short.
    expect(parents(r)).toHaveLength(2);
    expect(parents(r)[0]).toBe(r.git('rev-parse', 'next'));
    expect(r.git('merge-base', 'main', 'HEAD')).toBe(r.git('rev-parse', 'main'));
    expect(r.git('rev-parse', '--abbrev-ref', 'HEAD')).toBe('sync/1.21.1');
    // Generated files both sides rewrote: no page loses its date, the rest is regenerated.
    expect(JSON.parse(r.read(`${DATA}/lastmod.json`))).toEqual({ '/a/': '2026-12-20', '/b/': '2026-12-22', '/c/': '2026-12-22' });
    expect(JSON.parse(r.read(`${DATA}/size-budget.json`))).toEqual({ core: 900 });
}

describe('a 1.x release into `next`, before the first pre-release', () => {
    it('takes the numbers, the ranges, the changelogs and the dates of main, and keeps the notes that wait', () => {
        const r = repo();
        workOnNext(r);
        r.write('.changeset/a-break.md', '---\n"@aparte/core": major\n---\n\nA name is gone.\n');
        // A package main does not have, in step with the others, and a peer react gained here.
        r.write('packages/kit/package.json', json({ name: '@aparte/kit', version: '1.21.0', peerDependencies: { '@aparte/core': RANGE_1 } }));
        r.commit('a break and a package');
        ship1211(r);

        const { code, out } = r.run('main');
        expect(out).toContain('merge commit');
        expect(code).toBe(0);
        expectBothCodes(r);
        expect(version(r, 'core')).toBe('1.21.1');
        for (const name of ['react', 'kit']) {
            expect(version(r, name)).toBe('1.21.1');
            expect(JSON.parse(r.read(`packages/${name}/package.json`)).peerDependencies['@aparte/core']).toBe('>=1.21.1 <2.0.0');
        }
        for (const file of ['CHANGELOG.md', 'packages/core/CHANGELOG.md', `${DATA}/since.json`]) {
            expect(r.git('rev-parse', `HEAD:${file}`)).toBe(r.git('rev-parse', `main:${file}`));
        }
        expect(r.read('.changeset/a-break.md')).toContain('"@aparte/core": major');
    });
});

describe('a 1.x release into `next`, in 2.0.0-next.N', () => {
    function nextIn2() {
        const r = repo();
        workOnNext(r);
        r.write('.changeset/pre.json', json({ mode: 'pre', tag: 'next' }));
        r.release(NEXT, [NEXT, '1.21.0', '1.20.0'], `>=${NEXT} <3.0.0`, { '1.20': ['/x/old'], [NEXT]: ['/x/next', '/x/late'] });
        return r;
    }

    it('keeps the numbers of next, and every changelog section once, the highest first', () => {
        const r = nextIn2();
        ship1211(r);
        const { code } = r.run('main');
        expect(code).toBe(0);
        expectBothCodes(r);
        expect(version(r, 'core')).toBe(NEXT);
        expect(JSON.parse(r.read('packages/react/package.json'))).toMatchObject({ version: NEXT, peerDependencies: { '@aparte/core': `>=${NEXT} <3.0.0`, react: '>=18' } });
        expect(JSON.parse(r.read('apps/docs/package.json')).version).toBe(NEXT);
        // The root one is over a megabyte: past Node's default buffer, reading it failed in silence.
        for (const file of ['CHANGELOG.md', 'packages/core/CHANGELOG.md']) {
            expect(headings(r.read(file))).toEqual([NEXT, '1.21.1', '1.21.0', '1.20.0']);
            for (const v of [NEXT, '1.21.1', '1.21.0', '1.20.0']) expect(r.read(file).split(`- what ${v} did\n`)).toHaveLength(2);
        }
        // `/x/new` was dropped by next; `/x/late` shipped on 1.x first, so that is its date.
        expect(JSON.parse(r.read(`${DATA}/since.json`))).toEqual({ names: { '1.20': ['/x/old'], '1.21.1': ['/x/late'], [NEXT]: ['/x/next'] } });
    });

    it('says which files were left as next has them', () => {
        const r = nextIn2();
        r.write('pnpm-lock.yaml', 'a: 1\n');
        r.commit('a lockfile');
        ship1211(r);
        r.git('switch', '-q', 'main');
        r.write('pnpm-lock.yaml', 'a: 2\n');
        r.commit('a transitive fix');
        r.git('switch', '-q', 'next');
        const { code, out } = r.run('main');
        expect(code).toBe(0);
        expect(r.read('pnpm-lock.yaml')).toBe('a: 1\n');
        expect(out).toMatch(/kept as next has them.*pnpm-lock\.yaml/);
    });

    it('does it again for the release after, and gives a package born on main the numbers of next', () => {
        const r = nextIn2();
        ship1211(r);
        expect(r.run('main').code).toBe(0);
        r.git('switch', '-q', 'next');
        r.git('merge', '-q', '--no-ff', '-m', 'the pull request', 'sync/1.21.1');
        r.git('switch', '-q', 'main');
        r.write('packages/late/package.json', json({ name: '@aparte/late', version: '1.21.2', peerDependencies: { '@aparte/core': '>=1.21.2 <2.0.0' } }));
        r.release('1.21.2', ['1.21.2', '1.21.1', '1.21.0', '1.20.0'], '>=1.21.2 <2.0.0', { '1.20': ['/x/old'], '1.21': ['/x/new'], '1.21.1': ['/x/late'] });
        r.git('switch', '-q', 'next');
        expect(r.run('main').code).toBe(0);
        expect(version(r, 'core')).toBe(NEXT);
        expect(JSON.parse(r.read('packages/late/package.json'))).toMatchObject({ version: NEXT, peerDependencies: { '@aparte/core': `>=${NEXT} <3.0.0` } });
        expect(headings(r.read('CHANGELOG.md'))).toEqual([NEXT, '1.21.2', '1.21.1', '1.21.0', '1.20.0']);
    });

    it('stops on a conflict in the code, and names the file', () => {
        const r = nextIn2();
        r.git('switch', '-q', 'main');
        r.write('packages/core/index.js', 'one\n\n\n\n\ntwo\n\n\n\n\n3\n');
        r.commit('the same line');
        ship1211(r);
        r.git('switch', '-q', 'main');
        r.write('packages/core/index.js', 'one\n\n\n\n\ntwo\n\n\n\n\n3\n');
        r.commit('the same line, again');
        r.git('switch', '-q', 'next');
        const { code, out } = r.run('main');
        expect(out).toContain('a person has to settle, in packages/core/index.js.\n');
        expect(code).toBe(1);
        // The merge stays open, so the commit that ends it is a merge commit.
        expect(existsSync(join(r.root, '.git/MERGE_HEAD'))).toBe(true);
    });
});

describe('what it refuses, before it touches anything', () => {
    it('a branch of a former run that holds work: a second run would drop it', () => {
        const r = repo();
        workOnNext(r);
        ship1211(r);
        expect(r.run('main').code).toBe(0);
        r.write('packages/core/index.js', 'settled by a person\n');
        r.commit('what a person settled');
        const settled = r.git('rev-parse', 'HEAD');
        r.git('switch', '-q', 'next');
        const { code, out } = r.run('main');
        expect(out).toContain('`sync/1.21.1` exists');
        expect(code).toBe(1);
        expect(r.git('rev-parse', 'sync/1.21.1')).toBe(settled);
    });

    it('the stable release that ends the pre-releases: next moves up to it instead', () => {
        const r = repo();
        r.git('switch', '-q', 'next');
        r.write('.changeset/pre.json', json({ mode: 'pre', tag: 'next' }));
        r.release(NEXT, [NEXT, '1.21.0', '1.20.0'], `>=${NEXT} <3.0.0`, { '1.20': ['/x/old'] });
        r.git('switch', '-q', 'main');
        r.git('merge', '-q', '--no-ff', '-m', 'next', 'next');
        r.git('rm', '-q', '.changeset/pre.json');
        r.release('2.0.0', ['2.0.0', NEXT, '1.21.0', '1.20.0'], '>=2.0.0 <3.0.0', { '1.20': ['/x/old'] });
        r.git('switch', '-q', 'next');
        const { code, out } = r.run('main');
        expect(out).toContain('git merge --ff-only main');
        expect(code).toBe(1);
        expect(r.git('rev-parse', '--abbrev-ref', 'HEAD')).toBe('next');
    });

    it('a note of main that names a package: 1.x has not shipped it', () => {
        const r = repo();
        r.git('switch', '-q', 'main');
        r.write('.changeset/a-fix.md', "---\n'@aparte/core': patch\n---\n\nA fix.\n");
        r.commit('a fix');
        r.git('switch', '-q', 'next');
        const { code, out } = r.run('main');
        expect(out).toContain('a-fix.md');
        expect(code).toBe(1);
        expect(r.git('rev-parse', '--abbrev-ref', 'HEAD')).toBe('next');
    });

    it('but lets an empty note through', () => {
        const r = repo();
        workOnNext(r);
        r.git('switch', '-q', 'main');
        r.write('.changeset/quiet-tools.md', '---\n---\n\nTooling only.\n');
        r.commit('tooling');
        ship1211(r);
        expect(r.run('main').code).toBe(0);
        expectBothCodes(r);
    });

    it('a branch that is not next', () => {
        const r = repo();
        ship1211(r);
        r.git('switch', '-q', '-c', 'feat/x');
        const { code, out } = r.run('main');
        expect(out).toContain('on `feat/x`');
        expect(code).toBe(1);
    });

    it('a tree with changes, and a release next already has', () => {
        const r = repo();
        r.git('switch', '-q', 'next');
        expect(r.run('main').out).toContain('already has');
        ship1211(r);
        r.write('packages/core/index.js', 'half done\n');
        const { code, out } = r.run('main');
        expect(out).toContain('not clean');
        expect(code).toBe(1);
    });
});
