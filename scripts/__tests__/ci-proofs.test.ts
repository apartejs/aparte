/**
 * What a push runs again, by what it changed. On this repository's own files: a rule that forgets one is met here, on the
 * day an app starts to read another or a job a new folder.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { browserJobs, changed, decide, proofs, treeOf } from '../ci-proofs.mjs';

type Keys = Record<string, { full: string; base?: string }>;
const root = resolve(import.meta.dirname, '../..');
const texts = new Map<string, string>();
/** What a browser check says is left out: this suite does not run again when one changes, so it may not depend on one. */
const read = (path: string): string => {
    if (!texts.has(path)) texts.set(path, /^e2e\/tests\/[^/]+\.spec\.ts$/.test(path) ? '' : readFileSync(resolve(root, path), 'utf8'));
    return texts.get(path)!;
};
const tree = treeOf(root);
const now = proofs(tree, read) as Keys;
const names = Object.keys(now);
const browsers = names.filter((name) => name.startsWith('e2e '));

/** The jobs whose key moves when this file changes, or comes. */
function again(path: string, which: 'full' | 'base' = 'full'): string[] {
    const known = tree.some((file) => file.path === path);
    const after = known ? tree.map((file) => (file.path === path ? { ...file, hash: 'another' } : file)) : [...tree, { path, hash: 'new' }];
    // What is read of it is still what it was: only its hash says it changed.
    const keys = proofs(after, (p: string) => (p === path && !known ? '' : read(p))) as Keys;
    return names.filter((name) => (keys[name]![which] ?? keys[name]!.full) !== (now[name]![which] ?? now[name]!.full));
}
/** Vanilla's checks read every package, on its two apps, and Firefox opens vanilla too. */
const walks = ['e2e vanilla 1-2', 'e2e vanilla 2-2', 'e2e vanilla-webkit 1-2', 'e2e vanilla-webkit 2-2', 'e2e vanilla-dist', 'e2e firefox'];
const shards = ['e2e vanilla 1-2', 'e2e vanilla 2-2', 'e2e vanilla-webkit 1-2', 'e2e vanilla-webkit 2-2'];

describe('what a push runs again', () => {
    it('everything, for the core, the lockfile, the workflow or the suite\'s own tools', () => {
        for (const path of ['packages/core/src/index.ts', 'packages/engine/src/index.ts', 'pnpm-lock.yaml', '.github/workflows/ci.yml', '.github/actions/setup/action.yml']) expect(again(path), path).toEqual(names);
        for (const path of ['e2e/kit/realchat.ts', 'e2e/helpers/settle.ts', 'e2e/playwright.config.ts', 'apps/examples/_shared/kit.ts']) expect(again(path), path).toEqual(expect.arrayContaining(browsers));
    });

    it('everything, for a file nobody thought of', () => {
        expect(again('something-new.toml')).toEqual(names);
    });

    it('the site alone, for the text of a changeset', () => {
        expect(again('.changeset/a-new-note.md')).toEqual(['site']);
        expect(again('.changeset/config.json').length).toBeGreaterThan(20);
        expect(again('CONTRIBUTING.md').filter((name) => name.startsWith('e2e '))).toEqual([]);
    });

    it('no browser of the matrix, for a page of the site; all of them for the list a tool of the suite reads there', () => {
        expect(again('apps/docs/src/pages/roadmap.astro').filter((name) => name.startsWith('e2e '))).toEqual([]);
        expect(again('apps/docs/src/pages/roadmap.astro')).toEqual(expect.arrayContaining(['site', 'e2e-site', 'unit', 'typecheck', 'lint']));
        // Read by a tool of the suite: the list of frozen names, which its checks hold every setting to.
        expect(again('apps/docs/src/data/frozen-surface.json')).toEqual(expect.arrayContaining(browsers));
    });

    it('a browser check brings what it names: a file of the site, a package no app of the job asks for', () => {
        const after = (says: string, path: string): string[] => {
            const saying = (p: string): string => (p === 'e2e/tests/links.spec.ts' ? says : read(p));
            const [before, then] = [tree, tree.map((file) => (file.path === path ? { ...file, hash: 'another' } : file))].map((files) => proofs(files, saying) as Keys);
            return browsers.filter((name) => before![name]!.full !== then![name]!.full);
        };
        expect(after('', 'packages/plugins/echarts/src/index.ts')).not.toContain('e2e kits');
        expect(after("import '@aparte/plugin-echarts'", 'packages/plugins/echarts/src/index.ts')).toEqual(browsers);
        expect(after("read('../../packages/plugins/echarts/src')", 'packages/plugins/echarts/src/index.ts')).toEqual(browsers);
        const budget = 'apps/docs/src/data/performance-budget.json';
        expect(after('', budget)).toEqual([]);
        expect(after(`new URL('../../${budget}', import.meta.url)`, budget)).toEqual(browsers);
    });

    it('for one browser check, itself: every job but the halves of a suite plays it alone', () => {
        const spec = 'e2e/tests/kit-places.spec.ts';
        expect(again(spec)).toEqual(['typecheck', 'lint', ...browsers]);
        expect(again(spec, 'base')).toEqual(['typecheck', 'lint', ...shards]);
        expect(again('e2e/tests/testing-guide.spec.ts')).toEqual(expect.arrayContaining(['site', 'e2e-site']));
    });

    it('the jobs that open it, for an app', () => {
        const opened = (path: string): string[] => again(path).filter((name) => name.startsWith('e2e '));
        expect(opened('apps/examples/kit-mantine/src/main.tsx')).toEqual(['e2e kits-more 2-2']);
        expect(opened('apps/examples/react/src/App.tsx')).toEqual(['e2e react', 'e2e frameworks-webkit', 'e2e firefox']);
        expect(opened('apps/examples/angular/src/main.ts')).toEqual(['e2e angular']);
    });

    it('the jobs whose apps ask for it, for a package; the full suite walks through them all', () => {
        const opened = (path: string): string[] => again(path).filter((name) => name.startsWith('e2e ') && !walks.includes(name));
        expect(opened('packages/wrappers/react-native/src/index.ts')).toEqual([]);
        expect(opened('packages/wrappers/vue/src/index.ts')).toEqual(['e2e vue', 'e2e frameworks-webkit', 'e2e kits-more 1-2', 'e2e kits-more 2-2', 'e2e kits-more-engines']);
        expect(opened('packages/wrappers/svelte/src/index.ts')).not.toContain('e2e react');
        expect(again('packages/wrappers/react-native/src/index.ts')).toEqual(expect.arrayContaining(['native', ...shards]));
    });

    it('no browser, for a unit test nor for a release: versions, floors and changelogs', () => {
        expect(again('packages/core/src/components/viewport/__tests__/reading-place.test.ts').filter((name) => name.startsWith('e2e '))).toEqual([]);
        const released = proofs(tree.map((file) => (/(^|\/)(package\.json|CHANGELOG\.md)$/.test(file.path) ? { ...file, hash: 'released' } : file)),
            (path: string) => (path.endsWith('package.json') ? read(path).replace(/"version": "[^"]+"/, '"version": "9.9.9"').replace(/("@aparte\/[^"]+": )">=[^"]+"/g, '$1">=9.9.0 <10"') : read(path))) as Keys;
        for (const name of browsers) expect(released[name], name).toEqual(now[name]);
        const dependency = proofs(tree, (path: string) => (path === 'packages/core/package.json' ? JSON.stringify({ ...JSON.parse(read(path)), dependencies: { another: '1.0.0' } }) : read(path))) as Keys;
        for (const name of browsers) expect(dependency[name]!.full, name).not.toBe(now[name]!.full);
    });
});

describe('the workflow and the keys', () => {
    const workflow = read('.github/workflows/ci.yml');
    it('every line of the browser matrix is read', () => {
        const lines = [...workflow.matchAll(/^\s+- \{ name: ([\w -]+), app:/gm)].map(([, name]) => `e2e ${name}`);
        expect(lines.length).toBeGreaterThan(15);
        expect(browsers).toEqual(lines);
        expect(browserJobs(workflow).filter(({ shard }) => shard).map(({ name }) => `e2e ${name}`)).toEqual(shards);
    });

    /** Each job of the file, and what it says. */
    const jobs = new Map(workflow.slice(workflow.indexOf('\njobs:')).split(/\n(?= {2}[\w-]+:\n)/).slice(1).map((text) => [/^ {2}([\w-]+):/.exec(text)![1]!, text]));
    /** Whose proof it goes by, and whose it leaves: one name, or one for each line of its matrix. */
    const goesBy = (text: string, field: 'hit' | 'key'): string[] => [...text.matchAll(new RegExp(`proofs\\)\\[(?:'([^']+)'|format\\('([^']+)')[^\\]]*\\]\\.${field}\\b`, 'g'))].map(([, one, each]) => one ?? each!);

    it('every job goes by the proof it leaves; the shards of the unit suite by that of the job that joins them', () => {
        const by = Object.fromEntries([...jobs].map(([name, text]) => [name, goesBy(text, 'hit')]).filter(([, said]) => said!.length));
        const leaves = Object.fromEntries([...jobs].map(([name, text]) => [name, goesBy(text, 'key')]).filter(([, said]) => said!.length));
        expect(by).toEqual({ ...leaves, test: ['unit'] });
        expect(leaves).toMatchObject({ coverage: ['unit'], e2e: ['e2e {0}'], 'node-floor-shard': ['node-floor {0}'] });
        const named = Object.values(leaves).flat().flatMap((key) => (key.includes('{0}') ? names.filter((name) => name.startsWith(key.replace('{0}', ''))) : [key]));
        expect(named.sort()).toEqual([...names].sort());
    });

    it('a job of a matrix always starts, for its names are required, and then does nothing at all', () => {
        for (const [name, text] of jobs) {
            if (!goesBy(text, 'hit').length) continue;
            const whole = / {4}if: .*\.hit$/m.test(text);
            expect(whole, name).toBe(!text.includes('    strategy:'));
            if (whole) continue;
            const steps = text.slice(text.indexOf('\n    steps:')).split(/\n {6}- /).slice(1);
            for (const step of steps) expect(step, `${name}: ${step.split('\n')[0]}`).toMatch(/^ {8}if: .*(env\.PROVED != 'true'|env\.PLAYS == 'true')/m);
        }
    });

    it('a proof is left by the last step, once the others passed', () => {
        for (const [name, text] of jobs) {
            if (!goesBy(text, 'key').length) continue;
            const last = text.replace(/\n( {2}#.*|\s*)(?=\n|$)/g, '').split(/\n {6}- /).pop()!;
            expect(last, name).toMatch(/^uses: \.\/\.github\/actions\/proof\n/);
            expect(last, name).not.toMatch(/always\(\)|failure\(\)|cancelled\(\)/);
        }
    });
});

it('a check is played again when it is new or not what it was, not when it is gone', () => {
    expect(changed({ 'tests/a.spec.ts': '1', 'tests/b.spec.ts': '1', 'tests/gone.spec.ts': '1' }, { 'tests/a.spec.ts': '1', 'tests/b.spec.ts': '2', 'tests/c.spec.ts': '1' }))
        .toEqual(['tests/b.spec.ts', 'tests/c.spec.ts']);
});

describe('what each job does', () => {
    const none = decide(now, []);
    const green = (...jobs: string[]): string[] => jobs.map((job) => none[job]!.key);

    it('runs whole, with no proof or when none is to be believed', () => {
        for (const said of [none, decide(now, null)]) for (const name of names) expect(said[name], name).toMatchObject({ hit: false, near: '' });
        expect(new Set(names.map((name) => none[name]!.key)).size, 'a key each').toBe(names.length);
        for (const name of names) expect(none[name]!.key).toMatch(/^[\w.-]+$/);
    });

    it('stays home on its own proof, and on no other\'s', () => {
        const said = decide(now, green('lint', 'e2e kits'));
        expect(names.filter((name) => said[name]!.hit)).toEqual(['lint', 'e2e kits']);
    });

    it('plays the checks that changed, when the rest is proved', () => {
        const before = decide({ ...now, 'e2e kits': { ...now['e2e kits']!, full: 'yesterday' } }, [])['e2e kits']!.key;
        const said = decide(now, [before, ...green('e2e vanilla 1-2')]);
        expect(said['e2e kits']).toMatchObject({ hit: false, near: before });
        expect(said['e2e kits-firefox'], 'another job, the same content').toMatchObject({ hit: false, near: '' });
        expect(decide(now, [before, ...green('e2e kits')])['e2e kits']).toMatchObject({ hit: true, near: '' });
        const half = decide({ ...now, 'e2e vanilla 1-2': { full: 'yesterday' } }, [])['e2e vanilla 1-2']!.key;
        expect(decide(now, [half])['e2e vanilla 1-2'], 'half a suite: all of it, or nothing').toMatchObject({ hit: false, near: '' });
    });

    it('builds the site for its checks, though the site is proved', () => {
        expect(decide(now, green('site')).site!.hit).toBe(false);
        expect(decide(now, green('site', 'e2e-site')).site!.hit).toBe(true);
    });
});
