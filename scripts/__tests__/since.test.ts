/**
 * The dates behind the "1.20+" badges. The script is driven over fixture files, never the
 * tree's: `--snapshot`, `--since`, `--changesets` and `--version` move its four inputs.
 */
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { compareVersions, flattenSurface, sortGroups, versionKey } from '../since-lib.mjs';
import { sinceEvent } from '../../apps/docs/scripts/lib/since.mjs';
import { sinceLabel } from '../../apps/docs/src/data/since-label.mjs';

const SCRIPT = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'since.mjs');
const REPO = resolve(dirname(SCRIPT), '..');

type Groups = Record<string, string[]>;

let dir: string;
let n = 0;
beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), 'aparte-since-'));
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

/** A surface of tokens, the dates written so far, and whether a changeset waits. */
function fixture({ tokens, names, pending = false, consumed }: { tokens: string[]; names: Groups; pending?: boolean; consumed?: string[] }) {
    const root = join(dir, String(n++));
    const changesets = join(root, 'changesets');
    mkdirSync(changesets, { recursive: true });
    writeFileSync(join(changesets, 'README.md'), 'not a changeset');
    if (pending) writeFileSync(join(changesets, 'brave-cats.md'), '---\n---\n');
    if (consumed) writeFileSync(join(changesets, 'pre.json'), JSON.stringify({ mode: 'pre', tag: 'next', changesets: consumed }));
    const snapshot = join(root, 'surface.json');
    const since = join(root, 'since.json');
    writeFileSync(snapshot, JSON.stringify({ frozenSince: { version: '0.17.0' }, tokens }));
    writeFileSync(since, JSON.stringify({ names }));
    return {
        run(...args: string[]) {
            const r = spawnSync(process.execPath, [SCRIPT, '--snapshot', snapshot, '--since', since, '--changesets', changesets, ...args], {
                cwd: REPO,
                encoding: 'utf8',
                windowsHide: true,
            });
            return { code: r.status, out: r.stdout, err: r.stderr };
        },
        names: () => (JSON.parse(readFileSync(since, 'utf8')) as { names: Groups }).names,
    };
}

const A = '/tokens/--a';
const B = '/tokens/--b';

describe('since — the stamp', () => {
    it('dates a new name with the version being released', () => {
        const f = fixture({ tokens: ['--a', '--b'], names: { '1.0': [A] } });
        const r = f.run('--stamp', '--version', '1.21.0');
        expect(r.err).toBe('');
        expect(r.code).toBe(0);
        expect(f.names()).toEqual({ '1.0': [A], '1.21': [B] });
    });

    it('dates a name from a patch release with its full number', () => {
        const f = fixture({ tokens: ['--a', '--b'], names: { '1.0': [A] } });
        f.run('--stamp', '--version', '1.21.3');
        expect(f.names()['1.21.3']).toEqual([B]);
    });

    it('drops a name the surface no longer has', () => {
        const f = fixture({ tokens: ['--a'], names: { '1.0': [A], '1.4': [B] } });
        expect(f.run('--stamp', '--version', '2.0.0').code).toBe(0);
        expect(f.names()).toEqual({ '1.0': [A] });
    });

    it('does not stamp while a changeset is pending', () => {
        const f = fixture({ tokens: ['--a', '--b'], names: { '1.0': [A] }, pending: true });
        const r = f.run('--stamp', '--version', '1.21.0');
        expect(r.code).toBe(1);
        expect(r.err).toContain('pending');
        expect(f.names()).toEqual({ '1.0': [A] });
    });

    it('stamps a prerelease, whose released changesets stay in the folder', () => {
        const f = fixture({ tokens: ['--a', '--b'], names: { '1.0': [A] }, pending: true, consumed: ['brave-cats'] });
        expect(f.run('--stamp', '--version', '2.0.0-next.0').code).toBe(0);
        expect(f.names()).toEqual({ '1.0': [A], '2.0.0-next.0': [B] });
    });

    it('still waits for a changeset the prerelease has not released', () => {
        const f = fixture({ tokens: ['--a', '--b'], names: { '1.0': [A] }, pending: true, consumed: ['calm-dogs'] });
        expect(f.run('--stamp', '--version', '2.0.0-next.0').code).toBe(1);
    });

    it('does not add a name to a released version', () => {
        const f = fixture({ tokens: ['--a', '--b', '--c'], names: { '1.0': [A], '1.21': [B] } });
        const r = f.run('--stamp', '--version', '1.21.0');
        expect(r.code).toBe(1);
        expect(r.err).toContain('already has its names');
        expect(f.names()).toEqual({ '1.0': [A], '1.21': [B] });
    });

    it('is a no-op when run twice', () => {
        const f = fixture({ tokens: ['--a', '--b'], names: { '1.0': [A], '1.21': [B] } });
        expect(f.run('--stamp', '--version', '1.21.0').code).toBe(0);
        expect(f.names()).toEqual({ '1.0': [A], '1.21': [B] });
    });
});

describe('since — the check', () => {
    it('finds the real file in the order the stamp writes, so a release adds lines and moves none', () => {
        const { names } = JSON.parse(readFileSync(join(REPO, 'apps/docs/src/data/since.json'), 'utf8')) as { names: Groups };
        expect(JSON.stringify(names)).toBe(JSON.stringify(sortGroups(names)));
    });

    it('passes on the real files', () => {
        const r = spawnSync(process.execPath, [SCRIPT], { cwd: REPO, encoding: 'utf8', windowsHide: true });
        expect(r.stderr).toBe('');
        expect(r.stdout).toContain('[since] OK');
    });

    it('refuses an undated name when no changeset is pending, and asks for one', () => {
        const r = fixture({ tokens: ['--a', '--b'], names: { '1.0': [A] } }).run('--version', '1.20.0');
        expect(r.code).toBe(1);
        expect(r.err).toContain('undated name');
        expect(r.err).toContain(B);
        expect(r.err).toContain('changeset');
        expect(r.err).not.toContain('since:stamp');
    });

    it('lets an undated name wait while a changeset is pending', () => {
        const r = fixture({ tokens: ['--a', '--b'], names: { '1.0': [A] }, pending: true }).run('--version', '1.20.0');
        expect(r.code).toBe(0);
        expect(r.out).toContain('1 name(s) will be dated');
    });

    it('refuses a name the surface no longer has', () => {
        const r = fixture({ tokens: ['--a'], names: { '1.0': [A, B] } }).run('--version', '1.20.0');
        expect(r.code).toBe(1);
        expect(r.err).toContain('stale');
    });

    it('lets a removed name wait while a changeset is pending', () => {
        const r = fixture({ tokens: ['--a'], names: { '1.0': [A, B] }, pending: true }).run('--version', '1.20.0');
        expect(r.code).toBe(0);
    });

    it('refuses a group newer than the version released', () => {
        const r = fixture({ tokens: ['--a', '--b'], names: { '1.0': [A], '1.22': [B] } }).run('--version', '1.21.0');
        expect(r.code).toBe(1);
        expect(r.err).toContain('1.22');
    });

    it('refuses a name dated twice', () => {
        const r = fixture({ tokens: ['--a'], names: { '1.0': [A], '1.4': [A] } }).run('--version', '1.20.0');
        expect(r.code).toBe(1);
        expect(r.err).toContain('twice');
    });

    it('refuses an empty surface rather than calling everything stale', () => {
        const r = fixture({ tokens: [], names: { '1.0': [A] } }).run('--version', '1.20.0');
        expect(r.code).toBe(1);
        expect(r.err).toContain('empty');
    });
});

describe('since — reading a surface and a version', () => {
    it('gives every name one key and skips the stamp', () => {
        expect(flattenSurface({
            frozenSince: { version: '0.17.0' },
            elements: { 'aparte-x': { package: 'p', attributes: ['a'] } },
        })).toEqual(['/elements/aparte-x/package', '/elements/aparte-x/attributes/a']);
    });

    it('keeps the date of an event that gains a detail', () => {
        const before = flattenSurface({ events: { typed: [], names: ['aparte-x'] } });
        expect(before).toEqual(['/events/aparte-x']);
        expect(flattenSurface({ events: { typed: ['aparte-x'], names: [] } })).toEqual(before);
    });

    it('names a minor by two numbers and a patch by three', () => {
        expect(['1.21.0', '1.21.3', '2.0.0-beta.1'].map(versionKey)).toEqual(['1.21', '1.21.3', '2.0.0-beta.1']);
    });

    it('orders versions by number, a prerelease before its release, undated last', () => {
        expect(['undated', '1.10', '2.0', '1.9', '2.0.0-beta.1', '1.9.2'].sort(compareVersions))
            .toEqual(['1.9', '1.9.2', '1.10', '2.0.0-beta.1', '2.0', 'undated']);
    });
});

describe('since — which date becomes a badge', () => {
    it.each([
        ['1.20', '1.20.0', '1.20+'],
        ['1.21.3', '1.22.0', '1.21.3+'],
        ['2.1', '2.3.0', '2.1+'],
        ['1.0', '1.20.0', null],
        ['undated', '1.20.0', null],
        // The next major starts from nothing: every 1.x name is part of 2.0.
        ['1.20', '2.0.0', null],
        ['2.0', '2.3.0', null],
        ['2.0.0-beta.1', '2.3.0', null],
        // What a page writes by hand may be ahead of the release that will ship it.
        ['1.21', '1.20.0', '1.21+'],
    ])('%s read from %s is %s', (since, core, label) => {
        expect(sinceLabel(since, core)).toBe(label);
    });
});

describe('since — an event of a plugin, which the frozen surface does not hold', () => {
    it('wears the release it arrived in', () => {
        // A 1.x date is news on 1.x only (`sinceLabel`): on 2.x the badge is silent.
        const major = JSON.parse(readFileSync(new URL('../../packages/core/package.json', import.meta.url), 'utf8')).version.split('.')[0];
        expect(sinceEvent('aparte-diff-hunk-action')).toEqual(major === '1' ? expect.stringContaining('>1.20+<') : '');
        expect(sinceEvent('aparte-card-action')).toBe('');
    });

    it('is refused without a date, so the page never says it was always there', () => {
        expect(() => sinceEvent('aparte-nobody-dated-me')).toThrow('PLUGIN_EVENTS');
    });
});
