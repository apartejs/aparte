/**
 * Core's private members under short names, in the files it publishes.
 *
 * A bundler shortens every variable and no property: it cannot know that nobody else reads
 * `this._scrollToBottom`. Core can, since the sources say `private`, so it renames them itself, once,
 * in every file it writes. The sources and the source maps keep the names a person reads.
 *
 * Only a name that starts with `_` and that every declaration in the sources calls `private`. What is
 * `protected`, or declared on a type, or written in an object, may be read outside core (the engine
 * reads `_meta`) and keeps its name; so does one the sources also write as a string, which no rename
 * would follow. The underscore stays: these members sit on elements of the page, beside the
 * browser's own properties and a framework's.
 *
 * `scripts/__tests__/short-names.test.ts` refuses a private name read on anything but `this`: that
 * object may come from another version of core, whose short names are not these.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { transform } from 'esbuild';
import ts from 'typescript';

const LETTERS = 'etnaisoclrdupmhgfybwvkxqjzETNAISOCLRDUPMHGFYBWVKXQJZ';
const NAME = /^_[a-zA-Z]/;

/** `{ _scrollToBottom: '_e', … }` for the sources under `src`, the most used name first. */
export function shortNames(src) {
    const uses = new Map(), closed = new Set(), open = new Set();
    const isPrivate = (node) => node.modifiers?.some((modifier) => modifier.kind === ts.SyntaxKind.PrivateKeyword);
    const visit = (node) => {
        const name = node.name && ts.isIdentifier(node.name) && NAME.test(node.name.text) ? node.name.text : null;
        if (name && ts.isPropertyAccessExpression(node)) uses.set(name, (uses.get(name) ?? 0) + 1);
        else if (name && (ts.isClassElement(node) || ts.isParameterPropertyDeclaration(node, node.parent))) (isPrivate(node) ? closed : open).add(name);
        else if (name && (ts.isTypeElement(node) || ts.isObjectLiteralElementLike(node))) open.add(name);
        else if (ts.isStringLiteralLike(node) && NAME.test(node.text) && !ts.isLiteralTypeNode(node.parent)) open.add(node.text);
        node.forEachChild(visit);
    };
    for (const file of readdirSync(src, { recursive: true })) {
        if (!/\.ts$/.test(file) || /\.d\.ts$|\.test\.ts$|__tests__/.test(file)) continue;
        visit(ts.createSourceFile(file, readFileSync(join(src, file), 'utf8'), ts.ScriptTarget.ESNext, true));
    }
    const count = (name) => uses.get(name) ?? 0;
    const names = [...closed].filter((name) => !open.has(name)).sort((a, b) => count(b) - count(a) || (a < b ? -1 : 1));
    const taken = new Set([...closed, ...open, ...uses.keys()]);
    const table = {};
    let next = 0;
    for (const name of names) {
        let short;
        do {
            const more = Math.floor(next / LETTERS.length);
            short = `_${more ? LETTERS[more - 1] : ''}${LETTERS[next % LETTERS.length]}`;
            next++;
        } while (taken.has(short));
        table[name] = short;
    }
    return table;
}

/** A Vite plugin that writes every file of the build with those names. */
export function shortNamesPlugin(src) {
    const mangleCache = shortNames(src);
    const mangleProps = new RegExp(`^(?:${Object.keys(mangleCache).join('|')})$`);
    return {
        name: 'aparte-short-names',
        async renderChunk(code) {
            const { code: short, map } = await transform(code, { loader: 'js', format: 'esm', target: 'es2022', sourcemap: true, mangleProps, mangleCache });
            return { code: short, map };
        },
    };
}
