/**
 * A repository to release from, in a temporary folder: the real scripts of the release, with `npm`,
 * `pnpm` and the network replaced. What a test reads is what npm would have been asked to do.
 */
import { afterEach } from 'vitest';
import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ALLOWED_MAJOR } from '../publishable.mjs';

export const SCRIPTS = resolve(dirname(fileURLToPath(import.meta.url)), '..');

export type Registry = Record<string, { versions: string[]; tags: Record<string, string> }>;

const made: string[] = [];
afterEach(() => {
    for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true });
});

export function temp(): string {
    const dir = mkdtempSync(join(tmpdir(), 'aparte-channel-'));
    made.push(dir);
    return dir;
}

export const git = (cwd: string, ...args: string[]) => execFileSync('git', args, { cwd, encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] }).trim();

export const writePre = (root: string, pre: { mode: string; tag: string } | null) => {
    mkdirSync(join(root, '.changeset'), { recursive: true });
    if (pre) writeFileSync(join(root, '.changeset/pre.json'), JSON.stringify(pre));
};

/** What each package of the tree carries, by its short name. */
export type Versions = Record<string, string>;
const lockstep = (version: string): Versions => ({ core: version, react: version });

export const setVersions = (root: string, versions: Versions) => {
    for (const [name, version] of Object.entries(versions)) {
        mkdirSync(join(root, 'packages', name), { recursive: true });
        writeFileSync(join(root, 'packages', name, 'package.json'), JSON.stringify({ name: `@aparte/${name}`, version }));
    }
};

/**
 * A repository with two packages, the real release scripts, and a `calls.log` of what npm and pnpm
 * were asked. `version` is the number both move to in its last commit, or one per package.
 */
export function tree(version: string | Versions, pre: { mode: string; tag: string } | null, npm: Registry, branch = 'main', before: Versions = lockstep(`${ALLOWED_MAJOR}.0.0`)) {
    const base = temp();
    const root = join(base, 'repo');
    const bin = join(base, 'bin');
    mkdirSync(join(root, 'scripts'), { recursive: true });
    mkdirSync(bin);
    for (const file of ['publishable.mjs', 'publish.mjs', 'align-dist-tags.mjs', 'release-pending.mjs', 'move-latest.mjs']) {
        if (existsSync(join(SCRIPTS, file))) cpSync(join(SCRIPTS, file), join(root, 'scripts', file));
    }
    setVersions(root, before);
    git(base, 'init', '-q', '--bare', 'origin.git');
    git(root, 'init', '-q', '-b', branch);
    git(root, 'config', 'user.name', 'test');
    git(root, 'config', 'user.email', 'test@example.com');
    git(root, 'remote', 'add', 'origin', join(base, 'origin.git'));
    git(root, 'add', '.');
    git(root, 'commit', '-qm', 'before');
    writePre(root, pre);
    setVersions(root, typeof version === 'string' ? lockstep(version) : version);
    git(root, 'add', '.');
    git(root, 'commit', '-qm', 'version', '--allow-empty');

    writeFileSync(join(base, 'registry.json'), JSON.stringify(npm));
    const log = join(base, 'calls.log');
    writeFileSync(log, '');
    writeFileSync(join(base, 'fake.cjs'), `
        const fs = require('node:fs');
        const [name, ...args] = process.argv.slice(2);
        const npm = JSON.parse(fs.readFileSync(${JSON.stringify(join(base, 'registry.json'))}, 'utf8'));
        if (args[0] === 'dist-tag' && args[1] === 'ls') {
            if (!npm[args[2]]) process.exit(1);
            console.log(Object.entries(npm[args[2]].tags).map(([t, v]) => t + ': ' + v).join('\\n'));
        } else if (args[0] === 'view') {
            const [, pkg, version] = /^(.+)@(.+)$/.exec(args[1]);
            if (npm[pkg]?.versions.includes(version)) console.log(version);
        } else fs.appendFileSync(${JSON.stringify(log)}, [name, ...args].join(' ') + '\\n');
    `);
    for (const name of ['npm', 'pnpm']) {
        writeFileSync(join(bin, `${name}.cmd`), `@"${process.execPath}" "${join(base, 'fake.cjs')}" ${name} %*\r\n`);
        writeFileSync(join(bin, name), `#!/bin/sh\nexec "${process.execPath}" "${join(base, 'fake.cjs')}" ${name} "$@"\n`);
        chmodSync(join(bin, name), 0o755);
    }
    // The registry and GitHub, without a network.
    writeFileSync(join(base, 'fetch.cjs'), `
        const npm = JSON.parse(require('node:fs').readFileSync(${JSON.stringify(join(base, 'registry.json'))}, 'utf8'));
        const answer = (body) => ({ ok: body !== null, status: body === null ? 404 : 200, json: async () => body });
        // STALE_READS: how many times npm's page of a package comes without its last version, as from a cache.
        let stale = Number(process.env.STALE_READS ?? 0);
        if (stale) globalThis.setTimeout = (then) => setImmediate(then);
        globalThis.fetch = async (input) => {
            const url = decodeURIComponent(String(input));
            if (url.startsWith('https://api.github.com/')) return answer(process.env.HAS_RELEASE ? {} : null);
            const tags = /-\\/package\\/(.+)\\/dist-tags$/.exec(url);
            if (tags) return answer(npm[tags[1]]?.tags ?? null);
            const [, name, version] = /registry\\.npmjs\\.org\\/(@[^/]+\\/[^/]+)(?:\\/(.+))?$/.exec(url);
            if (!npm[name]) return answer(null);
            if (version) return answer(npm[name].versions.includes(version) ? {} : null);
            const versions = stale-- > 0 ? npm[name].versions.slice(0, -1) : npm[name].versions;
            return answer({ versions: Object.fromEntries(versions.map((v) => [v, {}])) });
        };
    `);

    const run = (script: string, args: string[] = [], env: Record<string, string> = {}) => {
        const path = Object.keys(process.env).find((key) => key.toLowerCase() === 'path') ?? 'PATH';
        const inherited = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^GITHUB_|_SHA$/.test(key)));
        const result = spawnSync(process.execPath, ['--require', join(base, 'fetch.cjs'), join(root, 'scripts', script), ...args], {
            cwd: root, encoding: 'utf8', windowsHide: true,
            env: { ...inherited, GITHUB_REF_NAME: branch, [path]: `${bin}${delimiter}${process.env[path]}`, ...env },
        });
        return { code: result.status, out: result.stdout + result.stderr };
    };
    return { root, run, calls: () => readFileSync(log, 'utf8').split('\n').filter(Boolean) };
}
