/**
 * Core's long developer messages, out of the code a chat loads.
 *
 * The sources say `console.warn('…')`, as anywhere. In what is published, a warning whose fixed text
 * is long becomes `say(12, [holes])` and its words go to `later/words.js`, which a page fetches when
 * there is something to say: a chat that is set up right never asks for it. The help stays whole, in
 * production too, and works from a CDN: no `development` condition, no second build.
 *
 * `console.error` stays where it is: an error is said at once, with or without a network.
 *
 * A call keeps its number of lines, so the source maps stay right to the line.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import ts from 'typescript';

/** Below this, the number and the call weigh about as much as the words. */
const LONG = 60;

/** The fixed parts and the holes of `'a' + b + \`c${d}\``, or null when no part of it is text. */
function partsOf(node) {
    if (ts.isParenthesizedExpression(node)) return partsOf(node.expression);
    if (ts.isStringLiteralLike(node)) return { parts: [node.text], holes: [] };
    if (ts.isTemplateExpression(node)) {
        return { parts: [node.head.text, ...node.templateSpans.map((span) => span.literal.text)], holes: node.templateSpans.map((span) => span.expression) };
    }
    if (!ts.isBinaryExpression(node) || node.operatorToken.kind !== ts.SyntaxKind.PlusToken) return null;
    const [left, right] = [partsOf(node.left), partsOf(node.right)];
    if (!left && !right) return null;
    const a = left ?? { parts: ['', ''], holes: [node.left] }, b = right ?? { parts: ['', ''], holes: [node.right] };
    return { parts: [...a.parts.slice(0, -1), a.parts.at(-1) + b.parts[0], ...b.parts.slice(1)], holes: [...a.holes, ...b.holes] };
}

/** The long warnings of a file, in the order they are written. */
function warningsOf(file, text) {
    const sf = ts.createSourceFile(file, text, ts.ScriptTarget.ESNext, true);
    const found = [];
    const visit = (node) => {
        node.forEachChild(visit);
        if (!ts.isCallExpression(node) || node.expression.getText(sf) !== 'console.warn' || !node.arguments.length) return;
        const said = partsOf(node.arguments[0]);
        if (!said || said.parts.join('').length < LONG) return;
        const written = (one) => one.getText(sf);
        found.push({ start: node.getStart(sf), end: node.end, parts: said.parts, holes: said.holes.map(written), rest: node.arguments.slice(1).map(written) });
    };
    visit(sf);
    return found;
}

/** A Vite plugin: the published files, with their long warnings said by number. */
export function wordsPlugin(src) {
    const words = [], calls = new Map();
    const files = readdirSync(src, { recursive: true }).filter((file) => /\.ts$/.test(file) && !/\.d\.ts$|\.test\.ts$|__tests__|^later[\\/]/.test(file)).sort();
    for (const file of files) {
        const path = resolve(src, file), found = warningsOf(file, readFileSync(path, 'utf8'));
        if (found.length) calls.set(path, found.map((call) => ({ ...call, n: words.push(call.parts) - 1 })));
    }
    return {
        name: 'aparte-words',
        enforce: 'pre',
        transform(code, id) {
            const path = resolve(id.split('?')[0]);
            if (path === join(resolve(src), 'later', 'words.ts')) return { code: `export const words = ${JSON.stringify(words)};`, map: null };
            const found = calls.get(path);
            if (!found) return undefined;
            let out = code;
            for (const { start, end, n, holes, rest } of [...found].sort((a, b) => b.start - a.start)) {
                const was = code.slice(start, end), now = `aparteSay(${[n, `[${holes.join(', ')}]`, ...rest].join(', ')})`;
                const lines = (text) => text.split('\n').length;
                out = out.slice(0, start) + now + '\n'.repeat(Math.max(0, lines(was) - lines(now))) + out.slice(end);
            }
            const from = relative(dirname(path), join(src, 'later', 'say.js')).replace(/\\/g, '/');
            return { code: `import { say as aparteSay } from '${from.startsWith('.') ? from : `./${from}`}'; ${out}`, map: null };
        },
    };
}
