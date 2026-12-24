/**
 * Core's long developer messages ship apart from its code (`packages/core/scripts/words.mjs`): the
 * sources write `console.warn('…')`, the build leaves a number, and the words come from a file of
 * their own when there is something to say. The same lines run here as written, then as published.
 */
import { afterAll, describe, expect, it } from 'vitest';
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';
import { wordsPlugin } from '../../packages/core/scripts/words.mjs';

const CORE = resolve(dirname(fileURLToPath(import.meta.url)), '../../packages/core');
const esbuild = createRequire(join(CORE, 'package.json'))('esbuild') as typeof import('esbuild');

const dirs: string[] = [];
afterAll(() => { for (const dir of dirs) rmSync(dir, { recursive: true, force: true }); });

/** A `src` folder with these files, and core's own `later/`. */
function src(files: Record<string, string>): string {
    const dir = mkdtempSync(join(tmpdir(), 'aparte-words-'));
    dirs.push(dir);
    cpSync(join(CORE, 'src/later'), join(dir, 'later'), { recursive: true });
    for (const [file, text] of Object.entries(files)) {
        mkdirSync(dirname(join(dir, file)), { recursive: true });
        writeFileSync(join(dir, file), text);
    }
    return dir;
}

type Said = [level: string, ...args: unknown[]];

/** What `index.ts` writes on the console once it ran, built with the plugin or without. */
async function said(dir: string, published: boolean, lost = false): Promise<{ now: Said[]; all: Said[]; code: string }> {
    const { transform } = wordsPlugin(dir);
    const { readFileSync } = await import('node:fs');
    const { outputFiles } = await esbuild.build({
        entryPoints: [join(dir, 'index.ts')], bundle: true, write: false, format: 'iife', logLevel: 'silent', tsconfigRaw: '{}',
        plugins: [{
            name: 'published',
            setup(build) {
                build.onLoad({ filter: /\.ts$/ }, ({ path }) => {
                    if (lost && /words\.ts$/.test(path)) return { contents: `throw new Error('offline');`, loader: 'js' };
                    const text = readFileSync(path, 'utf8');
                    return { contents: published ? transform(text, path)?.code ?? text : text, loader: 'ts' };
                });
            },
        }],
    });
    const all: Said[] = [];
    const say = (level: string) => (...args: unknown[]) => { all.push([level, ...args]); };
    const code = outputFiles[0]!.text;
    runInNewContext(code, { console: { warn: say('warn'), error: say('error') } });
    const now = [...all];
    await new Promise((done) => setTimeout(done, 20));
    return { now, all, code };
}

const LINES = {
    'index.ts': `import './deep/more';
const name: string = 'chat', count = 2 as number, thrown = { message: 'no' };
console.warn('[aparte] a sentence that is long enough to be worth a file of its own, said as it is');
console.warn(
    \`[aparte] <\${name}> has \${count + 1} of them, \` +
    'and the rest of this sentence is on another line, ' + count + ' times: "' + name + '".',
    thrown, [1, 2],
);
console.warn(name + ' comes first in this one, and then a sentence that is long enough to be moved');
console.warn('[aparte] short', name);
console.warn(thrown);
console.error('[aparte] an error that is long enough to be moved, and that has to be said at once');`,
    'deep/more.ts': `export const more = () => console.warn('[aparte] from another folder, a sentence that is long enough to move', 1); more();`,
};

describe('a long console.warn', () => {
    it('a warning says the same words', async () => {
        const dir = src(LINES);
        const [written, published] = [await said(dir, false), await said(dir, true)];
        const sort = (all: Said[]) => all.map((one) => JSON.stringify(one)).sort();
        expect(written.all).toHaveLength(7);
        expect(sort(published.all)).toEqual(sort(written.all));
        // The ones that moved keep the order they were said in.
        const moved = (all: Said[]) => all.filter(([level, text]) => level === 'warn' && String(text).length > 60);
        expect(moved(published.all)).toEqual(moved(written.all));
    });

    it('its words are not in the code that said them, and an error keeps its own, at once', async () => {
        const { transform } = wordsPlugin(src(LINES));
        const { code } = transform(LINES['index.ts'], join(dirs.at(-1)!, 'index.ts'))!;
        expect(code).not.toContain('worth a file of its own');
        expect(code).toContain('[aparte] short');
        const { now } = await said(dirs.at(-1)!, true);
        expect(now).toContainEqual(['error', '[aparte] an error that is long enough to be moved, and that has to be said at once']);
        expect(now).toContainEqual(['warn', '[aparte] short', 'chat']);
    });

    it('a warning keeps its number of lines', () => {
        const dir = src(LINES);
        const { code } = wordsPlugin(dir).transform(LINES['index.ts'], join(dir, 'index.ts'))!;
        const lineOf = (text: string, what: string) => text.split('\n').findIndex((line) => line.includes(what));
        expect(code.split('\n')).toHaveLength(LINES['index.ts'].split('\n').length);
        for (const what of ['[aparte] short', 'console.warn(thrown)', 'console.error(']) expect(lineOf(code, what), what).toBe(lineOf(LINES['index.ts'], what));
    });

    it('what it names is read when it is said, not when the words arrive', async () => {
        const dir = src({ 'index.ts': `const seen = { n: 1, toString() { return String(this.n); } };
console.warn(\`[aparte] this one names an object, whose text is \${seen}, and is long enough to be moved\`);
seen.n = 2;` });
        expect((await said(dir, true)).all).toEqual((await said(dir, false)).all);
    });

    it('words that do not load leave their number, and what the sentence named', async () => {
        const { all } = await said(src(LINES), true, true);
        expect(all.map(([, text]) => text)).toContain('[aparte] message 2, whose text did not load: chat, 3, 2, chat');
        expect(all.find(([, text]) => String(text).startsWith('[aparte] message 2,'))?.slice(2)).toEqual([{ message: 'no' }, [1, 2]]);
    });
});
