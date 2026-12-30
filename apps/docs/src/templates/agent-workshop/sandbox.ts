/**
 * What runs the repository: its page and its tests, built from the files as they are and run in a
 * frame of their own, which cannot reach this page. A real app has a dev server and a test runner;
 * here the files are in memory, so their modules are put together in one script.
 */
import type { Files } from './repo';

/** `./units.js` seen from `src/parse.js`: `src/units.js`. */
function resolve(from: string, to: string): string {
    if (!to.startsWith('.') && !to.startsWith('/')) return to;
    const at = to.startsWith('/') ? [] : from.split('/').slice(0, -1);
    for (const part of to.split('/')) {
        if (part === '..') at.pop();
        else if (part && part !== '.') at.push(part);
    }
    return at.join('/');
}

/** One module as a function: its imports are asked for, its exports handed over. */
function moduleOf(path: string, source: string): string {
    const given: string[] = [];
    const body = source
        .replace(/^import\s+(?:\{([^}]*)\}\s*from\s*)?['"]([^'"]+)['"];?/gm, (_, names: string | undefined, from: string) => {
            const asked = `require(${JSON.stringify(resolve(path, from))})`;
            return names ? `const {${names.replace(/\bas\b/g, ':')}} = ${asked};` : `${asked};`;
        })
        .replace(/^export\s+((?:async\s+)?function|const|let|class)\s+([\w$]+)/gm, (_, kind: string, name: string) => {
            given.push(name);
            return `${kind} ${name}`;
        });
    return `${JSON.stringify(path)}: function (require, exports) {\n${body}\n${given.map((name) => `exports.${name} = ${name};`).join('\n')}\n}`;
}

/** The repository's modules in one script, which runs `entries` in turn. `extra`: modules that are not files of it. */
function bundle(files: Files, entries: readonly string[], extra: Readonly<Record<string, string>> = {}): string {
    const modules = [
        ...Object.entries(extra),
        ...[...files].filter(([path]) => path.endsWith('.js')),
    ].map(([path, source]) => moduleOf(path, source));
    const script = `const modules = {\n${modules.join(',\n')}\n};
const loaded = {};
function require(name) {
    if (loaded[name]) return loaded[name];
    if (!modules[name]) throw new Error('Cannot find module ' + name);
    modules[name](require, (loaded[name] = {}));
    return loaded[name];
}
${entries.map((entry) => `require(${JSON.stringify(entry)});`).join('\n')}`;
    // In a page, a script ends at the first thing that looks like its end tag.
    return `(() => {\n'use strict';\n${script}\n})();`.replace(/<\/script/gi, '<\\/script');
}

/** The page as a dev server would serve it: `index.html`, its style and its script in place. */
export function pageOf(files: Files): { html: string; title: string } {
    const source = files.get('index.html') ?? '';
    const html = source
        .replace(/<link rel="stylesheet" href="\/([^"]+)">/g, (_, path: string) => `<style>\n${files.get(path) ?? ''}</style>`)
        .replace(/<script type="module" src="\/([^"]+)"><\/script>/g, (_, path: string) => `<script>${bundle(files, [path])}</script>`);
    return { html, title: /<title>([^<]*)<\/title>/.exec(source)?.[1] ?? '' };
}

/** What `vitest` gives a test file, as far as these tests ask. */
const RUNNER = `
const show = (value) => typeof value === 'function' ? '[Function ' + (value.name || 'anonymous') + ']' : typeof value === 'string' ? "'" + value + "'" : String(value);
const path = [];
export const results = [];
export function describe(name, run) { path.push(name); run(); path.pop(); }
export function it(name, run) {
    const from = performance.now();
    let error = null;
    try { run(); } catch (e) { error = (e && e.name ? e.name + ': ' : '') + (e && e.message || String(e)); }
    results.push({ file: globalThis.file, path: [...path, name], error, ms: performance.now() - from });
}
function fail(message) { const e = new Error(message); e.name = 'AssertionError'; throw e; }
export function expect(actual) {
    return {
        toBe(wanted) { if (!Object.is(actual, wanted)) fail('expected ' + show(actual) + ' to be ' + show(wanted)); },
        toThrow(kind) {
            let thrown = null;
            try { actual(); } catch (e) { thrown = e; }
            if (!thrown) fail('expected ' + show(actual) + ' to throw an error');
            if (kind && !(thrown instanceof kind)) fail('expected error to be instance of ' + kind.name);
        },
    };
}
`;

interface Result { file: string; path: string[]; error: string | null; ms: number }

/** Longer than this, a test goes round in circles. */
const PATIENCE = 5000;

/** Run test files in a frame that is thrown away: what each test did, or why none ran. */
function runInFrame(files: Files, tests: readonly string[]): Promise<Result[] | string> {
    return new Promise((done) => {
        const frame = document.createElement('iframe');
        frame.setAttribute('sandbox', 'allow-scripts');
        frame.title = 'Tests';
        frame.hidden = true;
        const end = (answer: Result[] | string): void => {
            clearTimeout(timer);
            removeEventListener('message', hear);
            frame.remove();
            done(answer);
        };
        const hear = (event: MessageEvent): void => { if (event.source === frame.contentWindow) end(event.data as Result[] | string); };
        const timer = setTimeout(() => end(`Timed out after ${PATIENCE / 1000} s`), PATIENCE);
        addEventListener('message', hear);
        // Each test file under its own name, then the results. A file that cannot be read says so first.
        const extra: Record<string, string> = { vitest: RUNNER };
        const entries = tests.flatMap((path, i) => {
            extra[`file ${i}`] = `globalThis.file = ${JSON.stringify(path)};`;
            return [`file ${i}`, path];
        });
        extra['end'] = "import { results } from 'vitest';\nparent.postMessage(results, '*');";
        frame.srcdoc = `<script>onerror = (message) => { parent.postMessage(String(message).replace(/^Uncaught /, ''), '*'); };</script><script>${bundle(files, [...entries, 'end'], extra)}</script>`;
        document.body.append(frame);
    });
}

/** A stretch of what the runner prints, in the colour a terminal gives it: 31 red, 32 green, 36 cyan, 90 grey. */
const ink = (code: 31 | 32 | 36 | 90, text: string): string => `\u001b[${code}m${text}\u001b[39m`;
const badge = (text: string): string => `\u001b[30;41m ${text} \u001b[0m`;

/** What `pnpm test [file]` prints for the files as they are, and how it ends: the tests are run. */
export async function runTests(files: Files, only?: string): Promise<{ output: string; exitCode: number }> {
    const from = performance.now();
    const tests = [...files.keys()].filter((path) => path.endsWith('.test.js') && (!only || path.includes(only)));
    const lines = [ink(90, `> vitest run${only ? ` ${only}` : ''}`), ''];
    if (tests.length === 0) return { output: [...lines, 'No test files found, exiting with code 1', `filter: ${only ?? ''}`].join('\n'), exitCode: 1 };

    const results = await runInFrame(files, tests);
    if (typeof results === 'string') return { output: [...lines, `${badge('FAIL')} ${tests.join(' ')}`, ink(31, results)].join('\n'), exitCode: 1 };

    const failures = results.filter((result) => result.error);
    for (const path of tests) {
        const own = results.filter((result) => result.file === path);
        const failed = own.filter((result) => result.error);
        const ms = Math.max(1, Math.round(own.reduce((sum, result) => sum + result.ms, 0)));
        lines.push(failed.length
            ? ` ${ink(31, '❯')} ${path} ${ink(90, `(${own.length} tests |`)} ${ink(31, `${failed.length} failed`)}${ink(90, `) ${ms}ms`)}`
            : ` ${ink(32, '✓')} ${path} ${ink(90, `(${own.length} tests) ${ms}ms`)}`);
        if (failed.length === 0) continue;
        for (const { path: names, error } of own) {
            const name = names[names.length - 1]!;
            if (error) lines.push(ink(31, `   × ${name}`), ink(31, `     → ${error.replace(/^AssertionError: /, '')}`));
            else lines.push(`   ${ink(32, '✓')} ${name}`);
        }
    }
    for (const { file, path, error } of failures) {
        lines.push('', `${badge('FAIL')} ${file} > ${path.join(' > ')}`, ink(31, error!), '', ...frameOf(files.get(file)!, file, path[path.length - 1]!));
    }

    const failedFiles = new Set(failures.map((result) => result.file)).size;
    lines.push(
        '',
        ` Test Files  ${tally(failedFiles, tests.length - failedFiles)}`,
        `      Tests  ${tally(failures.length, results.length - failures.length)}`,
        `   Duration  ${Math.round(performance.now() - from)}ms`,
    );
    return { output: lines.join('\n'), exitCode: failures.length > 0 ? 1 : 0 };
}

/** The line of a test that failed, with the one before it, and where in it. */
function frameOf(source: string, file: string, name: string): string[] {
    const rows = source.split('\n');
    const first = rows.findIndex((row) => row.includes(`it('${name}'`));
    const at = rows.findIndex((row, i) => i > first && row.includes('expect('));
    if (first < 0 || at < 0) return [];
    const column = Math.max(rows[at]!.lastIndexOf('.to') + 1, 0);
    const gutter = (n: number | string): string => ink(90, `${String(n).padStart(7)}|`);
    return [
        ` ${ink(36, '❯')} ${file}:${at + 1}:${column + 1}`,
        `${gutter(at)} ${rows[at - 1]}`,
        `${gutter(at + 1)} ${rows[at]}`,
        `${gutter('')} ${' '.repeat(column)}${ink(31, '^')}`,
    ];
}

/** "1 failed | 5 passed (6)", the runner's summary line. */
function tally(failed: number, passed: number): string {
    const parts = [failed ? ink(31, `${failed} failed`) : '', passed ? ink(32, `${passed} passed`) : ''].filter(Boolean);
    return `${parts.join(' | ')} ${ink(90, `(${failed + passed})`)}`;
}
