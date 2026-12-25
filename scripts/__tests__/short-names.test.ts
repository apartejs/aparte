/**
 * Core ships its private members under short names (`packages/core/scripts/short-names.mjs`).
 *
 * A renamed member breaks without an error when somebody else reads it by its old name: another
 * package, core itself through a string, or another version of core on the same page, whose table is
 * not this one. So the first two cases read the repo's sources, and the rest hold the rule itself on
 * a few lines of code.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { shortNames, shortNamesPlugin } from '../../packages/core/scripts/short-names.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const CORE = join(ROOT, 'packages/core/src');
const ts = createRequire(join(ROOT, 'package.json'))('typescript') as typeof import('typescript');

const PRIVATE_LIKE = /^_[a-zA-Z]/;
const SKIPPED = /^(node_modules|dist|__tests__|\..+)$|\.(test|spec)\.tsx?$|\.d\.ts$/;

/** Every source file under `dir`, tests and builds left out. */
function sources(dir: string): string[] {
    return readdirSync(dir, { withFileTypes: true }).filter((entry) => !SKIPPED.test(entry.name)).flatMap((entry) => {
        const path = join(dir, entry.name);
        if (entry.isDirectory()) return sources(path);
        return entry.isFile() && /\.(ts|tsx|vue|svelte)$/.test(entry.name) ? [path] : [];
    });
}

interface Read { name: string; where: string }

/** Whether the function around `node` asked that `on` is an instance of `cls`: another copy of core has a class of its own. */
function isAskedToBe(on: import('typescript').Expression, cls: string | undefined, node: import('typescript').Node): boolean {
    let scope = node.parent;
    while (scope.parent && !ts.isFunctionLike(scope)) scope = scope.parent;
    const asks = (one: import('typescript').Node): boolean => (ts.isBinaryExpression(one) && one.operatorToken.kind === ts.SyntaxKind.InstanceOfKeyword
        && one.left.getText() === on.getText() && one.right.getText() === cls) || (ts.forEachChild(one, asks) ?? false);
    return asks(scope);
}

/**
 * The `_names` a file reads on something it does not own: any receiver but `this`, `super`, the class
 * around it and what it checked to be one of that class; a name written as a string; one taken out of
 * an object; and `this` itself in a class that extends one of core's.
 */
function readsOnOthers(file: string): Read[] {
    const text = readFileSync(file, 'utf8');
    const short = file.slice(ROOT.length + 1).replace(/\\/g, '/');
    if (/\.(vue|svelte)$/.test(file)) {
        return [...text.matchAll(/([\w$)\]]+)[?!]*\.(_[a-zA-Z]\w*)/g)].filter((m) => m[1] !== 'this').map((m) => ({ name: m[2]!, where: `${short} ${m[0]}` }));
    }
    const sf = ts.createSourceFile(file, text, ts.ScriptTarget.ESNext, true);
    const fromCore = new Set<string>();
    const reads: Read[] = [];
    const visit = (node: import('typescript').Node, cls: import('typescript').ClassLikeDeclaration | null): void => {
        const seen = (name: string) => {
            if (PRIVATE_LIKE.test(name)) reads.push({ name, where: `${short}:${sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1} ${node.getText(sf).slice(0, 60)}` });
        };
        if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier) && /^@aparte\/core(\/|$)/.test(node.moduleSpecifier.text)) {
            const named = node.importClause?.namedBindings;
            if (named && ts.isNamedImports(named)) for (const one of named.elements) fromCore.add(one.name.text);
        }
        if (ts.isClassLike(node)) cls = node;
        if (ts.isPropertyAccessExpression(node)) {
            const on = node.expression;
            const extendsCore = cls?.heritageClauses?.some((clause) => clause.token === ts.SyntaxKind.ExtendsKeyword && clause.types.some((type) => fromCore.has(type.expression.getText(sf))));
            const own = on.kind === ts.SyntaxKind.ThisKeyword ? !extendsCore : ts.isIdentifier(on) && (on.text === cls?.name?.text || isAskedToBe(on, cls?.name?.text, node));
            if (!own) seen(node.name.text);
        }
        if (ts.isStringLiteralLike(node) && !ts.isLiteralTypeNode(node.parent)) seen(node.text);
        if (ts.isBindingElement(node) && ts.isObjectBindingPattern(node.parent)) {
            const from = ts.isVariableDeclaration(node.parent.parent) ? node.parent.parent.initializer : undefined;
            if (from?.kind !== ts.SyntaxKind.ThisKeyword) seen((node.propertyName ?? node.name).getText(sf));
        }
        node.forEachChild((child) => visit(child, cls));
    };
    visit(sf, null);
    return reads;
}

/** A name read on an object of the package that reads it, not of core: `file name`. */
const OWN = new Set([
    'packages/plugins/subagents/src/aparte-subagent-view.ts _draw',
    'packages/wrappers/kit-material/src/fields.ts _handleKeydown', // Angular Material's
]);

describe('the names core shortens', () => {
    let table: Record<string, string>;
    beforeAll(() => { table = shortNames(CORE); });
    const renamed = (reads: Read[]) => reads.filter(({ name }) => Object.hasOwn(table, name)).map(({ where }) => where);

    it('are several hundred: the reader did not go blind', () => {
        expect(Object.keys(table).length).toBeGreaterThan(500);
        expect(sources(join(ROOT, 'packages/plugins')).length).toBeGreaterThan(100);
    });

    it('a name read outside core keeps its name', () => {
        const files = ['engine', 'plugins', 'providers', 'wrappers'].flatMap((dir) => sources(join(ROOT, 'packages', dir)));
        expect(renamed(files.flatMap(readsOnOthers).filter(({ name, where }) => !OWN.has(`${where.split(':')[0]} ${name}`)))).toEqual([]);
    });

    it('no private name is read on another object than this, or its own class', () => {
        expect(renamed(sources(CORE).flatMap(readsOnOthers))).toEqual([]);
    });
});

describe('shortNames, on a few lines', () => {
    const dirs: string[] = [];
    const src = (files: Record<string, string>) => {
        const dir = mkdtempSync(join(tmpdir(), 'aparte-names-'));
        dirs.push(dir);
        for (const [file, text] of Object.entries(files)) {
            mkdirSync(dirname(join(dir, file)), { recursive: true });
            writeFileSync(join(dir, file), text);
        }
        return dir;
    };
    afterAll(() => { for (const dir of dirs) rmSync(dir, { recursive: true, force: true }); });

    it('the most used name is the shortest, and the same sources give the same names', () => {
        const files = {
            'a.ts': 'class A { private _rare = 1; private _often = 2; go() { return this._often + this._often + this._rare; } }',
            'deep/b.ts': 'class B { private _alike = 1; private _also = 1; }',
        };
        const table = shortNames(src(files));
        expect(Object.keys(table)).toEqual(['_often', '_rare', '_alike', '_also']);
        expect(new Set(Object.values(table)).size).toBe(4);
        for (const short of Object.values(table)) expect(short).toMatch(/^_[a-zA-Z]{1,2}$/);
        expect(shortNames(src(files))).toEqual(table);
    });

    it("a constructor's private option without an underscore is left alone", () => {
        const table = shortNames(src({ 'a.ts': 'class A { private plain = 1; constructor(private readonly options: { a: 1 }, private _kept: number) {} go() { return this.options.a + this.plain + this._kept; } }' }));
        expect(Object.keys(table)).toEqual(['_kept']);
    });

    it('a name that is private in one place and not in another is left alone', () => {
        const table = shortNames(src({
            'a.ts': `class A { private _inProtected = 1; private _inInterface = 1; private _inObject = 1; private _inShorthand = 1; private _inString = 1; private _mine = 1; }`,
            'b.ts': `class B { protected _inProtected = 1; }
interface C { _inInterface?: number }
const _inShorthand = 1;
export const d = { _inObject: 1 }, e = { _inShorthand }, f = (a: A) => a['_inString'];`,
        }));
        expect(Object.keys(table)).toEqual(['_mine']);
    });

    it('a short name is never one the sources already use', () => {
        const free = Object.values(shortNames(src({ 'a.ts': 'class A { private _mine = 1; }' })));
        const taken = shortNames(src({ 'a.ts': `class A { private _mine = 1; public ${free[0]} = 2; }` }));
        expect(taken['_mine']).not.toBe(free[0]);
    });

    it('the published code does the same under those names, in every file', async () => {
        const dir = src({ 'a.ts': 'export class A { private _count = 1; _meta = 5; private static _made = 0; }', 'b.ts': 'class B { private _count = 2; }' });
        const { renderChunk } = shortNamesPlugin(dir);
        const code = `export class A { static _made = 3; _count = 1; _meta = 5; total() { const { _count } = this; return [_count + this._meta + A._made, '_count', this?._count]; } }`;
        const [one, two] = await Promise.all([renderChunk(code), renderChunk('export const read = (self) => self._count;')]);
        expect(one.code).not.toMatch(/\._count|\._made/);
        expect(one.code).toContain('_meta');
        const [{ A }, { read }] = await Promise.all([one, two].map((out) => import(/* @vite-ignore */ `data:text/javascript,${encodeURIComponent(out.code)}`)));
        expect(new A().total()).toEqual([9, '_count', 1]);
        expect(read(new A())).toBe(1);
    });
});
