/**
 * What each job of ci.yml has already proved, by content.
 *
 * A push used to run the thirty-nine jobs again whatever it changed: a changeset, one browser check, thirty minutes each.
 * Here every job gets a KEY made of all it can read. A job that ends green leaves a proof under its key, and the next push
 * that gives the same key does not run it. The `scope` job decides for the whole run, once: a proof that came or went in
 * the middle would leave a job waiting for files the one before it did not make.
 *
 * Every rule below says what a job does NOT read. A file nobody thought of counts for everybody: it runs a job for
 * nothing, and never passes one that should have run.
 *
 *   node scripts/ci-proofs.mjs decide <file>    what each job does, as JSON on one line; the file lists the proofs there
 *                                               are, the last first, and without it everything runs
 *   node scripts/ci-proofs.mjs specs <file>     writes what each browser check is made of, to keep with a proof
 *   node scripts/ci-proofs.mjs changed <file>   the browser checks that are not what they were in that file
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/** To throw every proof away: change it. */
const EDITION = '1';

/** A changeset's text. `pre.json` and `config.json` beside it are read by the site and by the unit tests. */
const NOTES = /^\.changeset\/[^/]+\.md$/;
const SPEC = /^e2e\/tests\/[^/]+\.spec\.ts$/;
const SPECS = /^e2e\/tests\//;
const SITE = /^apps\/docs\//;

/** What each job does not read. `checks` and `packages` always run, and `site` reads the changesets (frozen-surface). */
const NOT_READ = {
    typecheck: [NOTES],
    lint: [NOTES],
    unit: [NOTES, SPECS],
    'node-floor 1': [NOTES, SPECS],
    'node-floor 2': [NOTES, SPECS],
    examples: [NOTES, SPECS, SITE],
    packaging: [NOTES, SPECS],
    native: [NOTES, SPECS, SITE, /^apps\/examples\/(?!expo\/)/, /^e2e\/(ssr|tests-site|tests-ssr)\//],
    site: [SPECS],
    'e2e-site': [NOTES, SPECS],
    'e2e-ssr': [NOTES, SPECS, SITE, /(^|\/)CHANGELOG\.md$/, /^packages\/.*\/__tests__\//, /^apps\/examples\//, /^e2e\/(native|tests-site)\//],
};
/** The testing guide's check is printed in the guide. */
const READ_ALL_THE_SAME = { site: /^e2e\/tests\/testing-guide\.spec\.ts$/, 'e2e-site': /^e2e\/tests\/testing-guide\.spec\.ts$/ };

/** What no browser job of the matrix reads. A file of the site counts all the same when the suite names it (its budgets, its lists). */
const NOT_IN_A_BROWSER = [
    /\.md$/, /^context7\.json$/,
    /^packages\/.*\/__tests__\//, /^e2e\/(native|ssr|tests-site|tests-ssr)\//,
];

const sha = (text) => createHash('sha256').update(text).digest('hex').slice(0, 20);

/** A manifest without its version nor the floors `sync-peer-ranges` moves: a release changes nothing in a browser. */
function inert(manifest) {
    return JSON.stringify({ ...JSON.parse(manifest), version: '' }, (name, value) => (name.startsWith('@aparte/') && typeof value === 'string' && value.startsWith('>=') ? '' : value));
}

/** The jobs of the browser matrix, as ci.yml writes them. */
export function browserJobs(workflow) {
    return [...workflow.matchAll(/^\s+- \{ name: ([\w -]+), app: '([^']+)', projects: .*?, shard: '([^']*)' \}/gm)]
        .map(([, name, apps, shard]) => ({ name, apps: apps.split(','), shard }));
}

/** @param {{ path: string, hash: string }[]} tree @param {(path: string) => string} read */
export function proofs(tree, read) {
    const key = (files) => sha([EDITION, ...files.map(({ path, hash }) => `${path} ${hash}`)].join('\n'));
    const without = (rules, but) => tree.filter(({ path }) => but?.test(path) || !rules.some((rule) => rule.test(path)));
    const out = Object.fromEntries(Object.entries(NOT_READ).map(([job, rules]) => [job, { full: key(without(rules, READ_ALL_THE_SAME[job])) }]));

    // Our packages, by name: where each is, and what it asks for.
    const packages = new Map(tree.filter(({ path }) => /^packages\/.*package\.json$/.test(path) && !/\/(__tests__|fixtures)\//.test(path)).map(({ path }) => {
        const { name, dependencies, peerDependencies, optionalDependencies } = JSON.parse(read(path));
        return [name, { dir: dirname(path), asks: Object.keys({ ...dependencies, ...peerDependencies, ...optionalDependencies }) }];
    }));
    const text = (dir) => tree.filter(({ path }) => path.startsWith(dir) && !NOT_IN_A_BROWSER.some((rule) => rule.test(path)) && /\.([cm]?[jt]sx?|json|vue|svelte|s?css|html)$/.test(path)).map(({ path }) => read(path)).join('\n');
    const suite = text('e2e/');
    const seen = tree.filter(({ path }) => !NOT_IN_A_BROWSER.some((rule) => rule.test(path)) && (!SITE.test(path) || suite.includes(path.replace('apps/docs/', '')) || suite.includes(`/${basename(path)}`)))
        .map((file) => (/(^|\/)package\.json$/.test(file.path) ? { ...file, hash: sha(inert(read(file.path))) } : file));
    const examples = [...new Set(tree.map(({ path }) => /^apps\/examples\/([^/]+)\//.exec(path)?.[1]).filter(Boolean))];

    for (const { name, apps, shard } of browserJobs(read('.github/workflows/ci.yml'))) {
        // An app reads the sources of another (Angular 22 those of Angular): both count.
        const played = new Set(['_shared', ...apps]);
        for (const app of played) {
            const written = text(`apps/examples/${app}/`);
            for (const other of examples) if (new RegExp(`\\.\\./(apps/examples/)?${other}/`).test(written)) played.add(other);
        }
        const asked = new Set();
        const ask = (names) => names.filter((n) => packages.has(n) && !asked.has(n)).forEach((n) => { asked.add(n); ask(packages.get(n).asks); });
        for (const app of played) {
            const { dependencies, devDependencies } = JSON.parse(read(`apps/examples/${app}/package.json`));
            ask(Object.keys({ ...dependencies, ...devDependencies }));
        }
        // Named by the suite, a package is read whoever asks for it. Vanilla's checks walk through all of them, on its two apps.
        for (const [n, { dir }] of packages) if (apps.some((app) => app.startsWith('vanilla')) || suite.includes(n) || suite.includes(dir.replace('packages/', ''))) ask([n]);
        const away = [...packages].filter(([n]) => !asked.has(n)).map(([, { dir }]) => `${dir}/`);

        const files = seen.filter(({ path }) => !away.some((dir) => path.startsWith(dir))
            && (!path.startsWith('apps/examples/') || played.has(path.split('/')[2])));
        out[`e2e ${name}`] = {
            full: key(files),
            // The same less the checks themselves: proved, only the checks that changed are played. Not for half a suite: a check
            // that comes or goes moves the line between the two halves.
            ...(!shard && { base: key(files.filter(({ path }) => !SPEC.test(path))) }),
        };
    }
    return out;
}

/**
 * What each job does: the `key` it leaves its proof under, `hit` when there is one already, and `near` for a browser job
 * proved on this very content but for the checks themselves, with the proof that says which ones.
 * @param {string[] | null} known the proofs there are, the last first; `null` to believe none
 */
export function decide(keys, known) {
    const out = Object.fromEntries(Object.entries(keys).map(([job, { full, base }]) => {
        const start = `proof-${job.replaceAll(' ', '-')}-${base ?? 'whole'}-`, key = `${start}${full}`;
        const hit = known?.includes(key) ?? false;
        return [job, { key, hit, near: (!hit && base && known?.find((one) => one.startsWith(start))) || '' }];
    }));
    // Its checks open the site it builds: it stays home only when they do.
    out.site.hit &&= out['e2e-site'].hit;
    return out;
}

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const specs = () => Object.fromEntries(readdirSync(join(root, 'e2e/tests')).filter((name) => name.endsWith('.spec.ts')).sort()
    .map((name) => [`tests/${name}`, sha(readFileSync(join(root, 'e2e/tests', name)))]));

/** The checks that are new or not what they were. */
export const changed = (before, now) => Object.keys(now).filter((name) => before[name] !== now[name]);

export function treeOf(cwd = root) {
    return execFileSync('git', ['ls-tree', '-r', '-z', 'HEAD'], { cwd, encoding: 'utf8', maxBuffer: 1 << 28, windowsHide: true })
        .split('\0').filter(Boolean).map((line) => { const [what, path] = line.split('\t'); return { path, hash: what }; });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    const [, , what, file] = process.argv;
    if (what === 'specs') {
        mkdirSync(dirname(resolve(file)), { recursive: true });
        writeFileSync(file, JSON.stringify(specs()));
    } else if (what === 'changed') {
        console.log(changed(existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {}, specs()).join(' '));
    } else {
        const known = file && existsSync(file) ? readFileSync(file, 'utf8').split('\n').filter(Boolean) : null;
        const said = decide(proofs(treeOf(), (path) => readFileSync(join(root, path), 'utf8')), known);
        console.log(JSON.stringify(said));
        const those = (which) => Object.entries(said).filter(([, job]) => which(job)).map(([job]) => job).join(', ') || 'none';
        console.error(`already green on this content: ${those(({ hit }) => hit)}\nonly the browser checks that changed: ${those(({ near }) => near)}\nwhole: ${those(({ hit, near }) => !hit && !near)}`);
    }
}
